# model

Starts `llama-server` natively on the Mac (containers on macOS can't use the Metal GPU), on `127.0.0.1:9931`. The gateway forwards to it.

| Name                | Hugging Face file                         | Download | In memory | Use                                                                        |
| ------------------- | ----------------------------------------- | -------- | --------- | -------------------------------------------------------------------------- |
| `qwen3.8` (default) | `ggml-org/Qwen3.8-27B-GGUF:Q4_K_M`        | 19.0 GB  | ~26 GB    | Dense, slower, stronger at agent work                                      |
| `qwen3.6`           | `ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M`    | 20.4 GB  | ~22 GB    | Fast MoE (~3B active per token)                                            |
| `qwen3.8-flash`     | `ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL` | 102.0 GB | ~76 GB    | Flash-Next, 177B MoE; its 28.8 GB n-gram table is read from disk on demand |

"In memory" is what a loaded model holds at the `serve.sh` settings, before any requests: weights, KV cache for the one slot of 131072 tokens and compute buffers, measured with `rss` on 2026-11-06. A session adds more in CPU memory, which looks like context checkpoints: ~2 GB on `qwen3.6` after 15 requests, and ~2 GB on `qwen3.8` after 3 requests and still growing. `qwen3.8-flash` reached ~85 GB in a 25-request session, partly n-gram rows that macOS can drop again. The RAM prompt cache adds up to 8 GB once another session takes over the slot, including a new session started after the last one ended. That puts the worst case at an estimated ~38 GB for `qwen3.8` and ~32 GB for `qwen3.6`, not yet measured. Files come from `ggml-org`, the llama.cpp project's own org, to keep the supply chain short. `qwen3.8` and `qwen3.6` both run at Q4_K_M, the baseline for everyday use.

`qwen3.8-flash` reads its n-gram table from the SSD row by row (`--lazy-mode on`), and the SSD costs no measurable speed. Measured 2026-11-06 on an M5 Max with 16k-token prompts of random words, which read about four times more rows per token than a real session: prefill was 907–952 t/s with rows coming from the SSD, 892–938 t/s with the same rows already cached, and 908–916 t/s with the table kept resident (`--lazy-mode off`), which costs ~21 GB more at startup. Rows stay in memory after they're read, so `rss` climbs during a session, but they're clean file pages. Under memory pressure macOS dropped 8.4 GB of them, and the next request read back the 1 GB it needed at full speed. `--load-mode none` still reads the table lazily, but it turns the weights into 73 GB of memory macOS can't simply drop, so leave it at the default.

## Setup

The [root README](../README.md#setup) creates the API key at `~/.config/ltd/llama-api-key`, which the server requires, and downloads the default model. Download the others only if you'll use them:

```sh
llama download -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M --no-mmproj
llama download -hf ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL --no-mmproj
```

## Run

```sh
model/serve.sh            # qwen3.8
model/serve.sh qwen3.6
```

Extra arguments go to `llama-server`, e.g. `model/serve.sh qwen3.8 --verbose`. `PORT` changes the port from 9931; set the gateway's `UPSTREAM_PORT` to match. Each run logs to `logs/llama-server/<timestamp>-<model>/`: `version.txt`, `server.log`, and `prompts/` with each request's fully rendered prompt.

## Debugging cache misses

`CACHE_DEBUG=1 model/serve.sh` turns on llama-server's cache debugging: for each request that reuses a slot's cache, `server.log` shows the cached (`old`) and new (`new`) tokens around the first difference, marked `|`, then the same as token IDs. Nothing after the `|` means a full match. `CACHE_DEBUG_TOKENS` sets the tokens shown per side (default 40). This writes conversation snippets to the log.

```sh
run=$(ls -td logs/llama-server/* | head -1)
sed -E 's/\x1b\[[0-9;]*m//g' "$run/server.log" | grep -E 'old: |new: |selected slot'
```

Each `selected slot` line shows `f_sim` (share of the new prompt that matches the slot's cache) and `f_keep` (share of the slot's cache that survives). The RAM cache logs only at debug level: `model/serve.sh qwen3.6 -lv 5` adds saved prompts, better-prompt lookups and checkpoints. That level also logs response text (~6 MB in four minutes), so turn it off afterwards.

```sh
LC_ALL=C sed -E 's/\x1b\[[0-9;]*m//g' "$run/server.log" | grep -a -E 'selected slot|saving prompt|better prompt|cache state|context checkpoint|prompt eval time'
```

`serve.sh` explains `--slot-prompt-similarity 0.5`. Measured 2026-11-06 with one slot and qwen3.8: a 29k-token conversation returning after a short request from another session took 40 s at the default 0.1, which processed 23k tokens again, and 78 ms at 0.5, restored from RAM. That was a synthetic test; a real session the same day wasn't restored (see `docs/backlog.md`). A turn that more than doubles a conversation keeps its cache, so only the new tokens are processed. Measured 2026-11-03 with two slots and two sessions: at the default 0.1, a returning 34k-token session was processed again in full when switching slots would have kept 92% of the other session's cache; at 0.5 it was restored from RAM and each session kept its own slot. A new session still takes an occupied slot (~0.1 s to save the other to RAM), and a turn that more than doubles a conversation moves it to the other slot and is processed in full.

## Verify

Run from the repo root while the server is up. The server ignores the `model` field, so the examples use `local`. Everything except `/health` needs the key:

```sh
auth="Authorization: Bearer $(cat ~/.config/ltd/llama-api-key)"
```

1. Startup settings and memory. Expect `n_slots = 1, n_ctx_slot = 131072, kv_unified = 'false'` and no line about preserving reasoning (one appears only if it's off or unsupported; check 6 tests it). `--list-devices` shows the GPU's memory limit (110100 MiB on a 128 GB Mac); its "free" figure ignores the running server. `rss`, in KiB, is everything the process has resident and the best figure for comparing models: ~26 GB for qwen3.8 and ~22 GB for qwen3.6 when idle. In `footprint`, "Untagged" is mostly the KV cache (~8.3 GB, ~2.6 GB) and "mapped file" the weights (~18 GB, ~19 GB). Activity Monitor counts only the first. `phys_footprint_peak` is the high-water mark of everything but the weights: ~8.6 GB and ~2.9 GB when idle, rising with checkpoints and the RAM cache. Add the weights for the session's real peak, and read it before stopping the server. `In use system memory` is what the GPU holds across the whole Mac, in bytes. That includes ~2.7 GB from everything else, so it moves with other apps, and it falls to that baseline about 4 minutes after the last request, so read it while the model is busy.

   ```sh
   run=$(ls -td logs/llama-server/* | head -1)
   grep -E 'n_ctx_slot|preserving reasoning' "$run/server.log"
   llama-server --list-devices
   ps -o rss= -p "$(pgrep -x llama-server)"
   footprint -p "$(pgrep -x llama-server)" | grep -E 'Untagged|mapped file|TOTAL|phys_footprint'
   ioreg -r -c AGXAccelerator -d 1 -w 0 | grep -aoE '"In use system memory"=[0-9]+'
   ```

2. Health and the key. Expect `ok`, `401` without the key, `200` with it, then the model name. A `401` with the key usually means `auth` isn't set in this shell.

   ```sh
   curl -s localhost:9931/health; echo
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9931/v1/models
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9931/v1/models -H "$auth"
   curl -s localhost:9931/v1/models -H "$auth" | jq '.data[].id'
   ```

3. The Messages API, which Claude Code uses. Expect a `text` block, possibly after a `thinking` block.

   ```sh
   curl -s localhost:9931/v1/messages -H 'content-type: application/json' -H "$auth" -d '{
     "model": "local", "max_tokens": 1024,
     "messages": [{"role": "user", "content": "Reply with exactly: hello"}]
   }' | jq '.content'
   ```

4. A tool call. Expect `"stop_reason": "tool_use"` and a `tool_use` block with `{"path": "README.md"}`.

   ```sh
   curl -s localhost:9931/v1/messages -H 'content-type: application/json' -H "$auth" -d '{
     "model": "local", "max_tokens": 2048,
     "tools": [{"name": "read_file", "description": "Read a file from the repo",
       "input_schema": {"type": "object",
         "properties": {"path": {"type": "string"}}, "required": ["path"]}}],
     "messages": [{"role": "user", "content": "What is in README.md?"}]
   }' | jq '{stop_reason, content}'
   ```

5. Prompt cache reuse. The second run should reuse most of the prompt (`cache_n` tokens reused, `prompt_n` processed). If it reuses nothing, see the checkpoint flags in `serve.sh`.

   ```sh
   body=$(jq -n --arg nums "$(seq 1 3000)" '{model: "local", max_tokens: 16,
     messages: [{role: "user", content: ("Numbers:\n" + $nums + "\nWhat is the last one?")}]}')
   for i in 1 2; do
     curl -s localhost:9931/v1/chat/completions -H 'content-type: application/json' -H "$auth" \
       -d "$body" | jq -c '.timings | {cache_n, prompt_n, prompt_ms}'
   done
   ```

6. Earlier reasoning stays in the history. This renders a conversation through the chat template without running the model. Expect `1`; `0` means reasoning is dropped, which rewrites history and defeats the cache.

   ```sh
   curl -s localhost:9931/apply-template -H 'content-type: application/json' -H "$auth" -d '{"messages": [
     {"role": "user", "content": "hi"},
     {"role": "assistant", "content": "hello", "reasoning_content": "EARLIER-REASONING"},
     {"role": "user", "content": "again"}
   ]}' | jq -r .prompt | grep -c EARLIER-REASONING
   ```

7. Rendered prompts, exactly as the model sees them, special tokens included.

   ```sh
   ls "$run/prompts"
   head -c 800 "$run/prompts/$(ls "$run/prompts" | head -1)"
   ```

8. CORS is restricted. Expect `200 OK` for both, but `Access-Control-Allow-Origin` only for localhost. Without that header, a browser won't let other sites' pages read the response.

   ```sh
   for origin in https://example.com http://localhost:3000
   do
     printf '%-24s -> ' "$origin"
     curl -s -D - -o /dev/null -H "$auth" -H "Origin: $origin" localhost:9931/slots | tr -d '\r' \
       | grep -i -E '^(HTTP/|access-control-allow-origin)' | tr '\n' ' '; echo
   done
   ```

9. Speed, with the server stopped; each run takes several minutes. `pp` is prefill tokens/s, which dominates agent latency on a cache miss; `tg` is generation; `d` is context already loaded.

   ```sh
   llama-bench --offline -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M -p 4096 -n 128 -d 0,32768 -r 2
   llama-bench --offline -hf ggml-org/Qwen3.8-27B-GGUF:Q4_K_M -p 4096 -n 128 -d 0,32768 -r 2
   llama-bench --offline -hf ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL -p 4096 -n 128 -d 0,32768 -r 2
   ```
