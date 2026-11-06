# model

Starts `llama-server` natively on the Mac (containers on macOS can't use the Metal GPU), on `127.0.0.1:9931`. The gateway forwards to it.

| Name                | Hugging Face file                         | Download | In memory | Use                                                                        |
| ------------------- | ----------------------------------------- | -------- | --------- | -------------------------------------------------------------------------- |
| `qwen3.6` (default) | `ggml-org/Qwen3.6-35B-A3B-GGUF:Q8_0`      | 36.9 GB  | ~45 GB    | Fast MoE (~3B active per token), for iterating on the tooling              |
| `qwen3.8`           | `ggml-org/Qwen3.8-27B-GGUF:Q8_0`          | 28.6 GB  | ~60 GB    | Dense, slower, stronger at agent work                                      |
| `qwen3.8-flash`     | `ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL` | 102.0 GB | ~85 GB    | Flash-Next, 177B MoE; its 28.8 GB n-gram table is read from disk on demand |

"In memory" is GPU memory at the `serve.sh` settings: weights, KV cache for both slots and compute buffers, per `llama-fit-params`. The RAM prompt cache adds up to 8 GB. Files come from `ggml-org`, the llama.cpp project's own org, to keep the supply chain short. Q8_0 rules out quantization error while debugging. `serve.sh` maps each name to its file.

## Setup

```sh
mkdir -p ~/.config/ltd && openssl rand -hex 32 > ~/.config/ltd/llama-api-key && chmod 600 ~/.config/ltd/llama-api-key
llama download -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q8_0 --no-mmproj
llama download -hf ggml-org/Qwen3.8-27B-GGUF:Q8_0 --no-mmproj
llama download -hf ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL --no-mmproj
```

The server requires the key; `serve.sh` and the gateway read it from that path. Download only the models you'll use.

## Run

```sh
model/serve.sh            # qwen3.6
model/serve.sh qwen3.8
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

Why `--slot-prompt-similarity 0.5` (the reasoning is in `serve.sh`): measured 2026-11-03 with two sessions at the default 0.1, a returning 34k-token session was restored from RAM in 76 ms when switching slots would have kept 32% of the other session's cache, but processed again in full at 92%. At 0.5 it was restored from RAM (25 tokens processed) and each session kept its own slot. Remaining costs: a new session still takes an occupied slot (~0.1 s to save the other to RAM), and a turn that more than doubles a conversation moves it to the other slot and is processed in full (7.7k to 17.7k tokens, 7.1 s).

## Verify

Run from the repo root while the server is up. The server ignores the `model` field, so the examples use `local`. Everything except `/health` needs the key:

```sh
auth="Authorization: Bearer $(cat ~/.config/ltd/llama-api-key)"
```

1. Startup settings and memory. Expect `n_slots = 2, n_ctx_slot = 262144, kv_unified = 'false'` and no line about preserving reasoning (one appears only if it's off or unsupported; check 6 tests it). `--list-devices` shows the GPU's memory limit (110100 MiB on a 128 GB Mac); its "free" figure ignores the running server. In `footprint`, "Untagged" is mostly the KV cache (~10 GB for qwen3.6, ~32 GB for qwen3.8) and "mapped file" the weights (~34 GB, ~27 GB). Activity Monitor counts only the first.

   ```sh
   run=$(ls -td logs/llama-server/* | head -1)
   grep -E 'n_ctx_slot|preserving reasoning' "$run/server.log"
   llama-server --list-devices
   footprint -p "$(pgrep -x llama-server)" | grep -E 'Untagged|mapped file|TOTAL'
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
   llama-bench -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q8_0 -p 4096 -n 128 -d 0,32768 -r 2
   llama-bench -hf ggml-org/Qwen3.8-27B-GGUF:Q8_0 -p 4096 -n 128 -d 0,32768 -r 2
   ```
