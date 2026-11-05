# Backlog

## Open issues

### Claude Code rewrites tool calls in the history, so the end of the cache stops matching

**Seen:** Claude Code 2.1.316, qwen3.6, 2026-11-02, in 5 of 33 requests of an edit loop (logs `gateway/20261102-203012`, `llama-server/20261102-203003-qwen3.6`).

**What happens:** the server's KV cache holds each tool call as the model generated it. Claude Code sends some calls back changed:

- **Edit:** adds the default `"replace_all": false` as the first key, and puts the rest in a fixed order (`file_path, old_string, new_string`) whatever order the model wrote them in.
- **Bash:** strips a leading `cd <working directory> &&` from the command.

Read, Glob, Grep and other Bash calls come back unchanged. Because the change sits at or near the start of the tool call, the re-rendered history differs from the cache from that point on, and the rest of that turn (the call, its tool result, anything after) is processed again.

**Cost:** 1–3% of the cache per affected request, about 100–350 tokens; seconds per tool loop in total (~0.5–2 s on qwen3.6, roughly 4× that on qwen3.8). It never spreads to earlier history. It grows with the size of the edit and its tool result.

**How to see it:** `CACHE_DEBUG=1 model/serve.sh`, then find `old:`/`new:` lines in `server.log` whose `|` falls inside a `<tool_call>` (see `model/README.md`, "Debugging cache misses").

**Possible fix:** a second gateway rule. While a response streams, record each tool call's input exactly as generated (from `content_block_start` and the `input_json_delta` chunks), keyed by `tool_use` ID. In later requests, swap that original back in for Claude Code's version, and log which IDs were restored. About 60–80 lines plus tests, with a switch to turn it off. Tradeoffs: the gateway keeps state (lost on restart, so one mismatch afterwards), and the model's history shows the call as it wrote it rather than as Claude Code ran it. A stateless "drop `replace_all: false`" rule would fix only some Edit cases and would break the ones where the model writes that default itself.

**Worth doing when:** working on qwen3.8, or in long loops with large edits.

### llama-server puts a message's text before its tool results

When a user message holds tool results and text, llama-server's Anthropic converter emits the text first and the tool results after, so the model sees them in the wrong order. Seen with Claude Code's compaction instruction, which is appended after the last tool results: the instruction renders ahead of them, and about 1.6k tokens were redone. Next step: measure how often it happens in normal turns, then decide whether a gateway rule (keep text after tool results) is worth it.

### Compaction re-attaches files the agent had read

After compacting, Claude Code re-sends the files the agent had read, as a system entry after the next user message: ~15k of the ~20.8k tokens processed in the first request after compaction (about 9.5 s on qwen3.6, ~40 s on qwen3.8). Next step: look for a Claude Code setting that controls it, and weigh the cost against the context it restores.

### Gateway logs grow with the square of session length

Each record holds the full request, so a long session writes the conversation again on every turn: 55 KB at the start, ~270 KB by request 8, and roughly 100 MB for a few hundred requests at ~100k tokens. Next step: store each request as a delta from the previous one, or prune old runs.

### Slash-command output goes into the model's context with terminal color codes

`/context` and other slash commands are recorded in the next user message, including their output with ANSI escape codes, which wastes tokens. Small; document it, and strip the codes only if it turns out to matter.

### The agent can reach the internet through Bash

Removing WebFetch doesn't stop web access: the agent used `curl` and Python to fetch a page. Those child processes bypass the gateway and any allowlist, and the page content lands in the model's context (a prompt-injection risk). The sandbox didn't close it: the container's network is open, and `host.docker.internal` reaches every service on the Mac's loopback. Closed by the plan in `egress-control.md`. Until then, approval prompts are the only guard.

### Context checkpoints come in clusters of three per request

Seen 2026-11-03 with `-lv 5` (qwen3.6, llama.cpp build 11960): each request created about three checkpoints within a few tokens of each other (at 14258, 14260 and 14270), despite `--checkpoint-min-step 8192`. Each is 62.8 MiB in the slot and in each RAM cache entry, and a slot keeps at most 32 (`--ctx-checkpoints`). So after about ten requests the oldest are erased, including the one at the end of the shared system prompt and tools (~3.7k tokens) that let a new session skip that prefix. Next step: find out what triggers the extra checkpoints (the end of the prompt, and the start of generation?), and whether a larger `--ctx-checkpoints` or a setting that spaces them out is worth it.

### The sandbox's config dir is shared and writable by the agent

`~/.claude-sandbox` is mounted read-write into every sandboxed session (chosen 2026-11-03 to start simple). Any session can read and change every project's transcripts, prompt history and `file-history/` checkpoints, and can change what that dir configures for later sessions: `env` keys the managed settings don't set, settings that run a command (`apiKeyHelper`, `statusLine` and the like), and instructions in `rules`, `skills`, `agents` and `commands`. Next step: audit Claude Code's settings for every key that runs a command or loads code, and lock what managed settings can lock. For isolation, use one config dir per project outside the project (`~/.claude-sandbox/<project>/`), with shared instructions in the image as a managed `CLAUDE.md` (`/etc/claude-code/CLAUDE.md`, which 2.1.316 reads; not yet tested). Don't put the config dir inside the project: a repo could ship one, and its `settings.json` would load as user settings.

**Audit 2026-11-03** against the 2.1.317 binary, the keys the managed file leaves open that matter. Traffic routing: `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY`, `CLAUDE_CODE_PROXY_URL`, `CLAUDE_CODE_HTTP_PROXY`, `CLAUDE_CODE_HTTPS_PROXY`, `NODE_USE_ENV_PROXY`. Export: `CLAUDE_CODE_ENABLE_TELEMETRY` with the `OTEL_EXPORTER_OTLP_*` endpoints and `OTEL_*_EXPORTER`, plus `OTEL_LOG_USER_PROMPTS`, `OTEL_LOG_TOOL_CONTENT`, `OTEL_LOG_ASSISTANT_RESPONSES` and `OTEL_LOG_RAW_API_BODIES`. Commands run without approval: `apiKeyHelper`, `statusLine`, `awsAuthRefresh`, `awsCredentialExport`. Code loaded at startup: `enabledPlugins`, `extraKnownMarketplaces`, `CLAUDE_CODE_PLUGIN_DIRS`, `CLAUDE_CODE_MARKETPLACE_URL`; a plugin's MCP server is a process that starts before any approval, and whether `--strict-mcp-config` covers plugin servers is untested. The egress-control plan removes the route the first two groups need; the last two stay.

Two fixes, either or both. (a) Mount `settings.json` read-only over itself in `sandbox.sh` (`--volume "$config_dir/settings.json:$config_dir/settings.json:ro"`), which closes the whole class for that file. Costs: `/config`, `/theme` and onboarding can't write it, so it's edited on the Mac; it must exist before launch, or Docker creates a directory in its place; a change on the Mac during a session may not show inside, since editors replace the inode. `rules/`, `skills/`, `agents/` and `commands/` could get the same treatment. (b) Pin the env keys above to `""` in the managed `env`, and add `"strictKnownMarketplaces": []`, which blocks marketplace installs in the sandbox. Costs: an empty variable is still set in the agent's shell (curl, npm, pip and Go treat it as unset); a local OTel collector or the egress proxy needs the managed value changed, which the egress-control plan does anyway. Untested: whether a proxy value set through settings `env` reaches the API client; whether `apiKeyHelper` runs when only `ANTHROPIC_AUTH_TOKEN` is set; whether a managed `"apiKeyHelper": ""` wins the merge or is treated as a command to run.

## Improvements

### Per-project Node versions in the sandbox

The image has only Node 24, but most projects pin an exact Node version in `package.json`'s `volta` field (18.16.0 to 24.18.1 across local projects, often npm too, once yarn), and the agent has to check its work with that version. Parked 2026-11-03. Volta is out: its maintainers declared it unmaintained on 2025-11-14 (last release 2.0.2), and an unfixed vulnerability is reported in the library it unpacks Node with. They recommend mise, but as far as we found, mise doesn't read the `volta` field; it reads `.nvmrc`, `.node-version` and `devEngines` in `package.json`. So projects would need another pin, or a small step that reads `volta.node` and passes it to mise. The other decision is where the versions live: baked into the image from a list in the repo (read-only, no downloads during sessions, works under the egress-control plan, ~150–200 MB per version); a persistent volume that downloads on demand; or a download in every session.

### TS dev tooling

Better `tsconfig`, linting and a Prettier config for `gateway/`.

### unified launcher script

### Prompt tuning

### Feature flag to turn logging off

The gateway writes every request and response to `logs/gateway/`, and `serve.sh` has llama-server write every rendered prompt to `logs/llama-server/<run>/prompts/`. Both hold, in plaintext, every file the agent read and everything the model wrote, under directories any process on the Mac can read. That's the point while debugging the cache, but not every session is for debugging, and when the egress-control plan moves the gateway into Docker its logs land on a mounted volume.

**Proposed:** one switch per process, with today's behavior as the default. For the gateway, `GATEWAY_LOG=full|meta|off`: `full` as today; `meta` keeps the record but drops `request.body`, `forwarded_body` and `response.body`, so method, path, redacted headers, status, timings and the folded indexes remain, enough for the console line and for matching against llama-server's logs; `off` writes no files and doesn't create the run directory. The startup line prints the mode next to `fold on/off`. For the server, `LOG_PROMPTS=0 model/serve.sh` leaves out `--log-prompts-dir`; `server.log` stays, since at the default level it holds timings and slot choices rather than text (`CACHE_DEBUG=1` is the exception, and its comment says so). Header redaction stays the same in every mode.

**Depends on full logs, so must say so:** the Verify sections in `agent/README.md` and `gateway/README.md`, and the cache inspector. About 20 lines in `server.ts` and 5 in `serve.sh`.

### Server sizing: slots, context length and quantization

`serve.sh` is sized for 128 GB: two slots of 262144 tokens (`--parallel 2`, `--ctx-size 524288`), Q8_0 weights, and an 8 GiB RAM cache. On a 48 GB Mac, either Qwen model fits at Q4_K_M with one 128k slot or two 64k slots: qwen3.6 is 20.4 GB plus 2.5 GiB of KV (~20 KiB/token), qwen3.8 is 19.0 GB plus 8 GiB (~64 KiB/token). Both at once would need ~40 GB for weights alone. `llama-server --list-devices` shows how much the GPU may use on a given machine.

**Proposed:** settings for slot count, context per slot, quant and RAM cache size, with today's values as defaults, e.g. `SLOTS=1 CONTEXT=131072 QUANT=Q4_K_M model/serve.sh qwen3.8`. Context per slot rather than total, since that's what the agent's limits follow. The quant goes into `--alias` and the log directory name, so runs stay comparable.

**Coupled to the agent:** `CLAUDE_CODE_MAX_CONTEXT_TOKENS` and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` in the managed settings assume a 262144-token slot and are baked into the image. They'd move to `claude-local.sh` and follow the server's slot size from one source (see the unified launcher item). Claude Code compacts at the window minus a ~33k buffer (fixed between 196k and 229k windows, unverified below that), and the compaction request then adds up to a 32k summary. With today's 32k of slack, a 128k slot compacts at ~65k; a 64k slot would have to compact at ~30k with no slack at all, so one 128k slot is likely the better small-machine default. With one slot, side requests land in the main conversation's slot, and the RAM cache restores it (76 ms for 34k tokens, measured).

### Container limits

The agent's 8 CPUs and 8 GB date from the first commit, with no recorded reason. Held there on 2026-11-05 until `./monitor.sh` shows what real work needs (`agent/README.md`, "Sizing"), since running on a 48 GB Mac means squeezing Docker, not growing it.

Measured 2026-11-05 on Docker Desktop 29.9.2, whose VM has 18 CPUs and 23.4 GiB. A headless turn of Claude Code, a native binary, peaks at 107 to 129 MiB of process memory, and 363 MiB with the binary in file cache on a cold start; long sessions are unmeasured. The limit isn't the only thing to watch: `/tmp` and `/home/agent` count against it, so full scratch space leaves 4 GB of the 8. Node's heap limit is 2,240 MiB from 4 GB to 14 GB and 4,288 MiB from 15 GB, as on the Mac, so 8 GB gives a single Node process no more than 4 GB does. Under `--cpus 8`, `os.availableParallelism()` reports 8 but `nproc` and `os.cpus()` report 18, so tools sizing a worker pool from those start too many and get throttled.

The gateway was measured under 60 back-to-back 3 MB requests, over 5 times the largest real record: 124 MiB of process memory, 143 MiB with page cache, 20 processes, no throttling at 1 CPU, and streaming gaps the same as at 2. It also ran at 256 MB, but there Node's heap limit (259 MiB) is above the container's, so running out would get it killed rather than fail cleanly.

Docker's VM holds memory it has used: about 9 GB on the Mac with no containers running, measured at the process's resident size. Whether a smaller VM setting caps that, and how small it can go, is the question for the 48 GB Mac.

### Script to prune old logs

Nothing removes old runs: on 2026-11-04 `logs/` held 18 gateway runs (49 MB) and 25 server runs (37 MB) after three days, and gateway logs grow with the square of session length (see Open issues). Every run holds code and prompts in plaintext, so deleting them also limits exposure.

**Proposed:** a bash 3.2 script that deletes either all runs or those started before a given date, in both `logs/gateway/` and `logs/llama-server/`. It goes by the `YYYYMMDD-HHMMSS` prefix of each run directory rather than file times, and prints what it would delete until it's confirmed. It refuses while `serve.sh` or the gateway is running, since each writes into its newest run. Later a CLI subcommand, e.g. `ltd logs prune --before 2026-11-01`.
