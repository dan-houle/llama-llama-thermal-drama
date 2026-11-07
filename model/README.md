# model

Starts `llama-server` natively on the Mac (containers on macOS can't use the Metal GPU), on `127.0.0.1:9931`. The gateway forwards to it.

| Name                | Hugging Face file                         | Download | In memory | Use                                                                        |
| ------------------- | ----------------------------------------- | -------- | --------- | -------------------------------------------------------------------------- |
| `qwen3.8` (default) | `ggml-org/Qwen3.8-27B-GGUF:Q4_K_M`        | 19.0 GB  | ~26 GB    | Dense, slower, stronger at agent work                                      |
| `qwen3.6`           | `ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M`    | 20.4 GB  | ~22 GB    | Fast MoE (~3B active per token)                                            |
| `qwen3.8-flash`     | `ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL` | 102.0 GB | ~76 GB    | Flash-Next, 177B MoE; its 28.8 GB n-gram table is read from disk on demand |

"In memory" is what a loaded model holds at the `serve.sh` settings, before any requests: weights, KV cache for the one slot of 131072 tokens and compute buffers, measured with `rss` on 2026-11-06. A session adds more in CPU memory, which looks like context checkpoints: ~2 GB on `qwen3.6` after 15 requests, and ~2 GB on `qwen3.8` after 3 requests and still growing. `qwen3.8-flash` reached ~85 GB in a 25-request session, partly n-gram rows that macOS can drop again. The RAM prompt cache adds up to 8 GB once another session takes over the slot, including a new session started after the last one ended. That puts the worst case at an estimated ~38 GB for `qwen3.8` and ~32 GB for `qwen3.6`, not yet measured. Files come from `ggml-org`, the llama.cpp project's own org, to keep the supply chain short. `qwen3.8` and `qwen3.6` both run at Q4_K_M, the baseline for everyday use.

`qwen3.8-flash` reads its n-gram table from the SSD row by row (`--lazy-mode on`), and the SSD costs no measurable speed. Measured 2026-11-06 on an M5 Max with 16k-token prompts of random words, which read about four times more rows per token than a real session: prefill was 907–952 t/s with rows coming from the SSD, 892–938 t/s with the same rows already cached, and 908–916 t/s with the table kept resident (`--lazy-mode off`), which costs ~21 GB more at startup. Rows stay in memory after they're read, so `rss` climbs during a session, but they're clean file pages. Under memory pressure macOS dropped 8.4 GB of them, and the next request read back the 1 GB it needed at full speed. `--load-mode none` still reads the table lazily, but it turns the weights into 73 GB of memory macOS can't simply drop, so leave it at the default.

## Measured on a 48 GB Mac

On this Mac, `qwen3.6` is about 5.5 times faster than `qwen3.8` at prefill and about 4 times faster at generation, and its server uses 3.7 GiB less memory. That compares one short session of each on the same Mac and llama.cpp build, and it says nothing about the quality of the work. The first request of each session is the closest match, at ~4.9k uncached tokens: 1,287 vs 232 t/s prefill and 90 vs 22 t/s generation.

### qwen3.8

Measured 2026-11-06 on an M4 Max (16-core CPU, 40-core GPU, 48 GB) with `qwen3.8`, llama.cpp build 12110 and the `serve.sh` settings, on AC power in High Power mode with no thermal warnings recorded. This is one Claude Code session of three requests that ended at 19k tokens, so treat it as a first reading: long contexts, the RAM cache and the ~38 GB worst case weren't reached. Speeds and hit rates come from `server.log` (`prompt eval time`, `eval time`, `f_sim`), and the token counts match the gateway's `usage` fields.

| Request | Prompt tokens | Reused from cache | Hit rate | Prefill (t/s) | Tokens generated | Generation (t/s) | First byte |
| ------- | ------------- | ----------------- | -------- | ------------- | ---------------- | ---------------- | ---------- |
| 1       | 4,891         | 0                 | 0%       | 232           | 1,113            | 21.5             | 21.1 s     |
| 2       | 10,195        | 6,003             | 58.9%    | 199           | 549              | 21.3             | 21.1 s     |
| 3       | 16,078        | 10,743            | 66.8%    | 208           | 2,868            | 20.7             | 25.7 s     |
| All     | 31,164        | 16,746            | 53.7%    | 213           | 4,530            | 21.0             |            |

Every request reused the slot's whole cache (`f_keep = 1.000`), so nothing was lost. The hit rate is only this low because the conversation was short and each turn added 4–5k new tokens. Reuse saved about 79 s of an estimated 146 s of prefill.

Prefill sets the wait: about 4.7 s per 1,000 new tokens, against under 31 ms added by the gateway. No M5 Max run was recorded the same way, but its cache-miss timings imply ~500–575 t/s for `qwen3.8` (9,366 tokens in 18.8 s in `docs/backlog.md`, 23k in 40 s under "Debugging cache misses"), which makes this Mac roughly 2.5 times slower at prefill. At 213 t/s, a full miss at 98k tokens would take about 8 minutes, against the ~4 minutes `docs/backlog.md` estimates, and that's before any slowdown at depth, which wasn't measured.

Memory was read 3–6 minutes after the last request, so only `phys_footprint_peak` reflects a request in progress.

| Measure                                       | Reading                                     |
| --------------------------------------------- | ------------------------------------------- |
| Server total (`phys_footprint` + mapped file) | 26.6 GiB (9.6 GiB + 17.0 GiB)               |
| `phys_footprint_peak`                         | 9.8 GiB, ~1.2 GiB over the M5 Max idle ~8.6 |
| KV cache (`footprint` "Untagged")             | 8.2 GiB                                     |
| `rss`                                         | 25.4 GiB (26,682,000 KiB)                   |
| GPU `In use system memory`                    | 28.2 GiB, then 0.7–1.0 GiB once released    |
| GPU limit (`--list-devices`)                  | 38338 MiB (37.4 GiB)                        |
| Free memory, model held / released by the GPU | 19% / 77%                                   |
| Swap                                          | 0                                           |

On this Mac, use `footprint` rather than `rss`: `rss` is 1.15 GiB short of the server total because macOS had compressed that much of the process (`top`'s CMPRS column shows 1180 MiB). The model fit without swapping, but with little to spare, since the system compressor held 7.4 GiB. Docker's VM is the next largest user: it's sized at 23.4 GiB, and `top` showed a 5.3 GiB footprint and 8.0 GiB compressed with one container running. Adding that 5–13 GiB to the ~38 GB worst case gives an estimated 43–51 GiB before macOS and other apps, so expect compression or swap there. That isn't measured yet.

### qwen3.6

Measured 2026-11-06 on the same Mac, llama.cpp build and power settings (the log directories are named in UTC, so they say 20261107). This is one Claude Code session of seven requests that ended at 22k tokens, so it's also a first reading: long contexts, the RAM cache and the ~32 GB worst case weren't reached.

| Request | Prompt tokens | Reused from cache | Hit rate | Prefill (t/s) | Tokens generated | Generation (t/s) | First byte |
| ------- | ------------- | ----------------- | -------- | ------------- | ---------------- | ---------------- | ---------- |
| 1       | 4,853         | 0                 | 0%       | 1,287         | 335              | 90.0             | 3.8 s      |
| 2       | 6,457         | 4,849             | 75.1%    | 1,318         | 173              | 90.8             | 1.2 s      |
| 3       | 9,073         | 6,629             | 73.1%    | 1,311         | 650              | 88.8             | 1.9 s      |
| 4       | 9,751         | 9,722             | 99.7%    | 216           | 549              | 88.0             | 0.2 s      |
| 5       | 12,262        | 10,299            | 84.0%    | 1,205         | 325              | 87.0             | 1.7 s      |
| 6       | 12,615        | 12,586            | 99.8%    | 268           | 305              | 85.6             | 0.1 s      |
| 7       | 20,971        | 12,919            | 61.6%    | 1,072         | 754              | 79.6             | 7.5 s      |
| All     | 75,982        | 57,004            | 75.0%    | 1,169         | 3,091            | 86.0             |            |

Five of the six requests after the first reused the slot's whole cache (`f_keep = 1.000`). Request 2 had to process the first response again, 338 tokens or about 0.26 s, because Claude Code shortened two Bash commands in the history, the rewrite described in `docs/backlog.md`. The gateway logs show those two calls changed and the session's other 11 tool calls didn't. Reuse saved about 49 s of an estimated 65 s of prefill. Requests 4 and 6 added only 29 tokens each, so their prefill rates are mostly overhead; without them, prefill averaged 1,183 t/s.

Both speeds fell as the context grew: prefill from ~1,300 t/s under 10k tokens to 1,072 t/s at 13–21k, and generation from 90 to 80 t/s. One session can't show why. The largest turn added 8,052 tokens and waited 7.5 s for its first byte, and the gateway added at most 36 ms. The M5 Max has only a rough figure: ~20.8k tokens in about 9.5 s in `docs/backlog.md` implies ~2,200 t/s, which makes this Mac about 2 times slower at prefill for this model. At 1,072 t/s, a full miss at 98k tokens would take about 90 s, or longer if prefill keeps slowing at depth.

Memory was read 75 s after the last request, with the GPU still holding the model. The server total was 22.9 GiB (3.8 GiB `phys_footprint` + 19.0 GiB mapped file), including 2.6 GiB of KV cache, and `phys_footprint_peak` was 4.0 GiB, ~1.1 GiB over the M5 Max idle ~2.9. GPU `In use system memory` was 24.7 GiB, free memory was 37% and swap was 0. `rss` was 22.8 GiB (23,936,816 KiB), within 40 MiB of the total because macOS had compressed almost none of the process. Docker's VM was much smaller than in the `qwen3.8` run, with a 2.1 GiB footprint and 0.4 GiB compressed, so the two runs' free memory isn't a clean comparison.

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

1. Startup settings and memory. Expect `n_slots = 1, n_ctx_slot = 131072, kv_unified = 'false'` and no line about preserving reasoning (one appears only if it's off or unsupported; check 6 tests it). `--list-devices` shows the GPU's memory limit (110100 MiB on a 128 GB Mac, 38338 MiB on a 48 GB Mac); its "free" figure ignores the running server. `rss`, in KiB, is everything the process has resident and the best figure for comparing models: ~26 GB for qwen3.8 and ~22 GB for qwen3.6 when idle. In `footprint`, "Untagged" is mostly the KV cache (~8.3 GB, ~2.6 GB) and "mapped file" the weights (~18 GB, ~19 GB). Activity Monitor counts only the first. `phys_footprint_peak` is the high-water mark of everything but the weights: ~8.6 GB and ~2.9 GB when idle, rising with checkpoints and the RAM cache. Add the weights for the session's real peak, and read it before stopping the server. `In use system memory` is what the GPU holds across the whole Mac, in bytes. That includes ~2.7 GB from everything else, so it moves with other apps, and it falls to that baseline about 4 minutes after the last request, so read it while the model is busy.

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
   llama-bench -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M -p 4096 -n 128 -d 0,32768 -r 2
   llama-bench -hf ggml-org/Qwen3.8-27B-GGUF:Q4_K_M -p 4096 -n 128 -d 0,32768 -r 2
   ```
