# model

Starts `llama-server` natively on the Mac (containers on macOS can't use the Metal GPU), on `127.0.0.1:5262`. The gateway forwards to it.

| Name                | Hugging Face file                         | Download | In memory | Use                                                                        |
| ------------------- | ----------------------------------------- | -------- | --------- | -------------------------------------------------------------------------- |
| `qwen3.6` (default) | `ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M`    | 20.5 GB  | ~22 GB    | Fast MoE (~3B active per token)                                            |
| `qwen3.8`           | `ggml-org/Qwen3.8-27B-GGUF:Q4_K_M`        | 19.4 GB  | ~26 GB    | Dense, slower, stronger at agent work                                      |
| `qwen3.8-flash`     | `ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL` | 102.0 GB | ~76 GB    | Flash-Next, 177B MoE; its 28.8 GB n-gram table is read from disk on demand |

"In memory" is what a loaded model holds at the `serve.sh` settings, before any requests: weights, KV cache for the one slot of 131072 tokens and compute buffers, measured with `rss` on 2026-11-06 on a 128 GB M5 Max. Sessions add more; see [Memory](#memory). Files come from `ggml-org`, the llama.cpp project's own org, to keep the supply chain short. `qwen3.8` and `qwen3.6` both run at Q4_K_M, the baseline for everyday use.

## Setup

The [root README](../README.md#setup) creates the API key at `~/.config/ltd/llama-api-key`, which the server requires, and downloads the default model, the first line below. Download the others only if you'll use them:

```sh
llama download -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M --no-mmproj     # 20.5 GB
llama download -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q8_0 --no-mmproj       # 36.9 GB
llama download -hf ggml-org/Qwen3.8-27B-GGUF:Q4_K_M --no-mmproj         # 19.4 GB
llama download -hf ggml-org/Qwen3.8-27B-GGUF:Q8_0 --no-mmproj           # 28.6 GB
llama download -hf ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL --no-mmproj  # 102.0 GB
llama download -hf ggml-org/Qwen3.8-Flash-Next-GGUF:Q8_0 --no-mmproj    # 162.6 GB
```

`serve.sh` runs the Q4_K_M and IQ4_NL builds, as listed in the table at the top. The Q8_0 builds need a change to `serve.sh` before they can be served ([#66](https://github.com/dan-houle/llama-llama-thermal-drama/issues/66)). Flash-Next at Q8_0 is larger than a 128 GB Mac's memory.

## Run

```sh
model/serve.sh            # qwen3.6
model/serve.sh qwen3.8
```

Extra arguments go to `llama-server`, e.g. `model/serve.sh qwen3.8 --verbose`. `PORT` changes the port from 5262; set the gateway's `UPSTREAM_PORT` and its guard's `LLAMA_SERVER_PORT` in `compose.yaml` to match. Each run logs to `logs/llama-server/<timestamp>-<model>/`: `version.txt`, `server.log`, and `prompts/` with each request's fully rendered prompt.

## Memory

What each model uses at the `serve.sh` settings, measured with the whole stack running: `model/serve.sh`, `docker compose up` and an agent session. Figures come from a 128 GB M5 Max unless noted otherwise.

A session adds more in CPU memory, which looks like context checkpoints: ~2 GB on `qwen3.6` after 15 requests, and ~2 GB on `qwen3.8` after 3 requests and still growing. `qwen3.8-flash` reached ~85 GB in a 25-request session, partly n-gram rows that macOS can drop again. The RAM prompt cache adds up to 8 GB once another session takes over the slot, including a new session started after the last one ended. That puts the worst case at an estimated ~38 GB for `qwen3.8` and ~32 GB for `qwen3.6`, not yet measured.

### How to measure

1. Start `model/serve.sh` and take the readings below before any requests.
2. Start the gateway and an agent session (root README, [Run](../README.md#run)) and work as usual. Read `In use system memory` while a request is running.
3. Read `phys_footprint_peak` again before stopping the server.

`--list-devices` shows the GPU's memory limit (110100 MiB on a 128 GB Mac, 38338 MiB on a 48 GB Mac); its "free" figure ignores the running server. `rss`, in KiB, is everything the process has resident and the best figure for comparing models: ~26 GB for qwen3.8 and ~22 GB for qwen3.6 when idle. In `footprint`, "Untagged" is mostly the KV cache (~8.3 GB, ~2.6 GB) and "mapped file" the weights (~18 GB, ~19 GB). Activity Monitor counts only the first. `phys_footprint_peak` is the high-water mark of everything but the weights: ~8.6 GB and ~2.9 GB when idle, rising with checkpoints and the RAM cache. Add the weights for the session's real peak, and read it before stopping the server. `In use system memory` is what the GPU holds across the whole Mac, in bytes. That includes ~2.7 GB from everything else, so it moves with other apps, and it falls to that baseline about 4 minutes after the last request, so read it while the model is busy.

```sh
llama-server --list-devices
ps -o rss= -p "$(pgrep -x llama-server)"
footprint -p "$(pgrep -x llama-server)" | grep -E 'Untagged|mapped file|TOTAL|phys_footprint'
ioreg -r -c AGXAccelerator -d 1 -w 0 | grep -aoE '"In use system memory"=[0-9]+'
```

### Flash-Next's n-gram table

`qwen3.8-flash` reads its n-gram table from the SSD row by row (`--lazy-mode on`), and the SSD costs no measurable speed. Measured 2026-11-06 on an M5 Max with 16k-token prompts of random words, which read about four times more rows per token than a real session: prefill was 907–952 t/s with rows coming from the SSD, 892–938 t/s with the same rows already cached, and 908–916 t/s with the table kept resident (`--lazy-mode off`), which costs ~21 GB more at startup. Rows stay in memory after they're read, so `rss` climbs during a session, but they're clean file pages. Under memory pressure macOS dropped 8.4 GB of them, and the next request read back the 1 GB it needed at full speed. `--load-mode none` still reads the table lazily, but it turns the weights into 73 GB of memory macOS can't simply drop, so leave it at the default.

### Sessions on a 48 GB M4 Max

These come from a 48 GB M4 Max (16-core CPU, 40-core GPU), measured 2026-11-06 with llama.cpp build 12110, the files as `ggml-org` uploaded them on 2026-10-19 and the `serve.sh` settings, on AC power in High Power mode with no thermal warnings recorded. Each model ran one short Claude Code session, so these are first readings: long contexts, the RAM cache and the ~38 GB and ~32 GB worst cases weren't reached.

#### qwen3.8

One session of three requests, ending at 19k tokens.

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

`rss` leaves out pages macOS has compressed, so it undercounts when memory is tight: in the `qwen3.8` run it was 1.15 GiB short of the server total, matching the 1180 MiB in `top`'s CMPRS column. On a 48 GB Mac, `footprint` is the better figure. The model fit without swapping, but with little to spare, since the system compressor held 7.4 GiB. Docker Desktop's VM was the next largest user: it was set to 23.4 GiB, and `top` showed a 5.3 GiB footprint and 8.0 GiB compressed with one container running. Adding that 5–13 GiB to the ~38 GB worst case gives an estimated 43–51 GiB before macOS and other apps, enough to expect compression or swap. That hasn't been measured.

#### qwen3.6

One session of seven requests, ending at 22k tokens.

Memory was read 75 s after the last request, with the GPU still holding the model. The server total was 22.9 GiB (3.8 GiB `phys_footprint` + 19.0 GiB mapped file), including 2.6 GiB of KV cache, and `phys_footprint_peak` was 4.0 GiB, ~1.1 GiB over the M5 Max idle ~2.9. GPU `In use system memory` was 24.7 GiB, free memory was 37% and swap was 0. `rss` was 22.8 GiB (23,936,816 KiB), within 40 MiB of the total because macOS had compressed almost none of the process. Docker's VM was much smaller than in the `qwen3.8` run, with a 2.1 GiB footprint and 0.4 GiB compressed, so the two runs' free memory isn't a clean comparison.

## Speed by chip

`llama-bench` runs the model on its own, without the server or a session, so it shows what each chip can do. `pp` is prefill in tokens/s, which sets the wait on a cache miss, and `tg` is generation. Each column is a context depth: tokens already in the KV cache when the test runs. Cells read `pp / tg`; "—" means the model didn't fit at that depth, and a blank means it hasn't been run.

### How to run

Run from the repo root with the server stopped. Each `llama-bench` line covers one model and quant at three depths, and most of its time goes into filling the deeper contexts: on an M4 Max, `qwen3.6` at Q4_K_M took about 3 minutes and `qwen3.8` at Q4_K_M about 14. Results go to `logs/llama-bench/<timestamp>/`, gitignored like the other logs: one JSONL file per line, and `mac.txt` with the chip, core counts and memory, which the row labels need. `-oe md` also prints the usual table.

```sh
out=logs/llama-bench/$(date -u +%Y%m%d-%H%M%S)
mkdir -p "$out"
system_profiler SPHardwareDataType SPDisplaysDataType | grep -E 'Chip|Memory:|Total Number of Cores' > "$out/mac.txt"
args=(--offline -p 4096 -n 128 -d 0,32768,65536 -r 2 -o jsonl -oe md)
llama-bench -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q4_K_M "${args[@]}" > "$out/qwen3.6-Q4_K_M.jsonl"
llama-bench -hf ggml-org/Qwen3.6-35B-A3B-GGUF:Q8_0 "${args[@]}" > "$out/qwen3.6-Q8_0.jsonl"
llama-bench -hf ggml-org/Qwen3.8-27B-GGUF:Q4_K_M "${args[@]}" > "$out/qwen3.8-Q4_K_M.jsonl"
llama-bench -hf ggml-org/Qwen3.8-27B-GGUF:Q8_0 "${args[@]}" > "$out/qwen3.8-Q8_0.jsonl"
llama-bench -hf ggml-org/Qwen3.8-Flash-Next-GGUF:IQ4_NL "${args[@]}" > "$out/qwen3.8-flash-IQ4_NL.jsonl"
```

Run only the lines that fit. Estimated from the weights plus the KV cache at 65536 tokens against the `--list-devices` limit: on a 48 GB Mac, `qwen3.6` at Q8_0 is tight at 65536 and Flash-Next doesn't fit at all. A 128 GB Mac fits all five.

### qwen3.6 (35B-A3B MoE)

| Mac                        | Quant  | 0            | 32k        | 64k        |
| -------------------------- | ------ | ------------ | ---------- | ---------- |
| M4 Max, 40-core GPU, 48 GB | Q4_K_M | 1,591 / 94.9 | 675 / 76.2 | 368 / 55.4 |

M4 Max Q4_K_M: measured 2026-11-08 with llama.cpp build 12110 and the file as `ggml-org` uploaded it on 2026-11-08. Generation at 64k varied between repetitions (61.3 and 49.6 t/s).

### qwen3.8 (27B dense)

| Mac                        | Quant  | 0          | 32k        | 64k        |
| -------------------------- | ------ | ---------- | ---------- | ---------- |
| M4 Max, 40-core GPU, 48 GB | Q4_K_M | 229 / 21.5 | 156 / 18.9 | 118 / 14.4 |

M4 Max Q4_K_M: measured 2026-11-08 with llama.cpp build 12110 and the file as `ggml-org` uploaded it on 2026-11-08.

### qwen3.8-flash (Flash-Next, 177B MoE)

Needs a 128 GB Mac.

| Mac | Quant | 0   | 32k | 64k |
| --- | ----- | --- | --- | --- |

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

`serve.sh` explains `--slot-prompt-similarity 0.5`. Measured 2026-11-06 with one slot and qwen3.8: a 29k-token conversation returning after a short request from another session took 40 s at the default 0.1, which processed 23k tokens again, and 78 ms at 0.5, restored from RAM. That was a synthetic test; a real session the same day wasn't restored (see [#63](https://github.com/dan-houle/llama-llama-thermal-drama/issues/63)). A turn that more than doubles a conversation keeps its cache, so only the new tokens are processed. Measured 2026-11-03 with two slots and two sessions: at the default 0.1, a returning 34k-token session was processed again in full when switching slots would have kept 92% of the other session's cache; at 0.5 it was restored from RAM and each session kept its own slot. A new session still takes an occupied slot (~0.1 s to save the other to RAM), and a turn that more than doubles a conversation moves it to the other slot and is processed in full.

`serve.sh` also turns off llama.cpp's default `--cache-idle-slots`, which copies every other idle slot that changed into the RAM cache before each request starts. With one slot there's nothing to copy. Measured 2026-11-13 with two slots, two sessions and qwen3.8-flash: the copy delayed requests by 783 ms for a 27k-token slot and 561 ms for a 31k-token one. With it off, that wait stayed under 2 ms. Then a third session took one session's slot, saving that session to RAM in 694 ms. When the two sessions came back, each took a slot, saving its occupant and restoring itself from RAM in 776 ms and 127 ms, and processed only 75 and 14 new tokens.

## Verify

Run from the repo root while the server is up. The server ignores the `model` field, so the examples use `local`. Everything except `/health` needs the key:

```sh
auth="Authorization: Bearer $(cat ~/.config/ltd/llama-api-key)"
```

1. Startup settings. Expect `n_slots = 1, n_ctx_slot = 131072, kv_unified = 'false'` and no line about preserving reasoning (one appears only if it's off or unsupported; check 6 tests it). [Memory](#memory) covers reading memory use.

   ```sh
   run=$(ls -td logs/llama-server/* | head -1)
   grep -E 'n_ctx_slot|preserving reasoning' "$run/server.log"
   ```

2. Health and the key. Expect `ok`, `401` without the key, `200` with it, then the model name. A `401` with the key usually means `auth` isn't set in this shell.

   ```sh
   curl -s localhost:5262/health; echo
   curl -s -o /dev/null -w '%{http_code}\n' localhost:5262/v1/models
   curl -s -o /dev/null -w '%{http_code}\n' localhost:5262/v1/models -H "$auth"
   curl -s localhost:5262/v1/models -H "$auth" | jq '.data[].id'
   ```

3. The Messages API, which Claude Code uses. Expect a `text` block, possibly after a `thinking` block.

   ```sh
   curl -s localhost:5262/v1/messages -H 'content-type: application/json' -H "$auth" -d '{
     "model": "local", "max_tokens": 1024,
     "messages": [{"role": "user", "content": "Reply with exactly: hello"}]
   }' | jq '.content'
   ```

4. A tool call. Expect `"stop_reason": "tool_use"` and a `tool_use` block with `{"path": "README.md"}`.

   ```sh
   curl -s localhost:5262/v1/messages -H 'content-type: application/json' -H "$auth" -d '{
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
     curl -s localhost:5262/v1/chat/completions -H 'content-type: application/json' -H "$auth" \
       -d "$body" | jq -c '.timings | {cache_n, prompt_n, prompt_ms}'
   done
   ```

6. Earlier reasoning stays in the history. This renders a conversation through the chat template without running the model. Expect `1`; `0` means reasoning is dropped, which rewrites history and defeats the cache.

   ```sh
   curl -s localhost:5262/apply-template -H 'content-type: application/json' -H "$auth" -d '{"messages": [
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

8. Only same-origin requests and loopback names pass. Expect `200 OK` for the server's own origin, `403 Forbidden` for another site and for a localhost page on another port, and no `Access-Control-Allow-Origin` header for any, so no other page can read a response. Then `403` for another `Host`, as a DNS rebinding page would send, even on `/health`.

   ```sh
   for origin in http://localhost:5262 https://example.com http://localhost:3000
   do
     printf '%-24s -> ' "$origin"
     curl -s -D - -o /dev/null -H "$auth" -H "Origin: $origin" localhost:5262/slots | tr -d '\r' \
       | grep -i -E '^(HTTP/|access-control-allow-origin)' | tr '\n' ' '; echo
   done
   curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: evil.example' localhost:5262/health
   ```
