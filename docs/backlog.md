# Backlog

## Priorities

Ranked 2026-11-05 against `principles.md`. Details are in the items below, or in `egress-control.md` for the allowlist.

1. **Isolate the config dir** ("The sandbox's config dir is shared and writable by the agent"). A direct break of the Agent Isolation principles. It comes before the allowlist: today a bad session can read every project's transcripts but has nowhere to send them, and the allowlist reopens a route.
2. **Egress allowlist.** Without it the agent can't install packages, so it can't do real work, and it's how web traffic gets logged. Settle open decision 3 in `egress-control.md` first, since it can change the choice of proxy.
3. **48 GB server sizing** ("Server sizing"). A stated principle, and it needs no monitor data. Test it on a real 48 GB Mac.
4. **Make gitignored writes visible** ("The agent can write files git doesn't show"). This and priority 1 block "Make bypass the default". Its `node_modules` volume needs installs in the container, so it follows the allowlist.
5. **Log controls** ("Feature flag to turn logging off", "Script to prune old logs"). Opting out is a must in the principles, and following the allowlist lets the switch cover the egress proxy's logs.
6. **Harden and test the gateway** ("The gateway has no limit on request size or log volume", "Tests and CI for the boundary").
7. **Make bypass the default.** The goal of Security principle 9. It follows priority 6 because nobody watches an unattended session, which can fill the disk until the gateway's log limit exists.
8. **`ltd` CLI.** After the egress proxy (decided 2026-11-05). Nothing is blocked on it, but the slot size is set in two places until it lands ("Server sizing").
9. **Container limits.** It needs monitor data from real work, so it follows the allowlist.
10. **Per-project Node versions.** Pick the design during priority 2, since one option needs an allowlist entry.
11. **Cache and prompt work.** The open issues on tool-call rewrites, message order, compaction and checkpoints each cost seconds. Compaction matters more with the smaller slots of a 48 GB Mac.
12. **Housekeeping** ("Follow Claude Code's stable tag", "Advisory checks", "Prompt tuning", "TS dev tooling").

Later: TLS interception, a second enforcement layer, and the web search and fetch tools (`egress-control.md`).

## Open issues

### Claude Code rewrites tool calls in the history, so the end of the cache stops matching

Seen with Claude Code 2.1.316 and qwen3.6 on 2026-11-02, in 5 of 33 requests of an edit loop. The KV cache holds each tool call as the model generated it, but Claude Code adds `"replace_all": false` to Edit calls and reorders their keys, and strips a leading `cd <working directory> &&` from Bash calls. The rest of that turn is processed again: about 100–350 tokens per affected request, or ~0.5–2 s per tool loop on qwen3.6 and roughly 4× that on qwen3.8. It never spreads to earlier history. To see it, run `CACHE_DEBUG=1 model/serve.sh` and look for `old:`/`new:` lines whose `|` falls inside a `<tool_call>`.

**Possible fix:** a second gateway rule that records each tool call's input as generated, keyed by `tool_use` ID, and swaps it back into later requests. About 60–80 lines plus tests, with a switch to turn it off. The gateway would keep state, and the model's history would show the call as it wrote it rather than as Claude Code ran it. A stateless "drop `replace_all: false`" rule would break cases where the model writes that default itself. Worth doing when working on qwen3.8, or in long loops with large edits.

### llama-server puts a message's text before its tool results

When a user message holds tool results and text, llama-server's Anthropic converter emits the text first, so the model sees them in the wrong order. Seen with Claude Code's compaction instruction, which is appended after the last tool results: about 1.6k tokens were redone. Next step: measure how often it happens in normal turns, then decide whether a gateway rule is worth it.

### Compaction re-attaches files the agent had read

After compacting, Claude Code re-sends the files the agent had read, as a system entry after the next user message: ~15k of the ~20.8k tokens processed in the first request after compaction (about 9.5 s on qwen3.6, ~40 s on qwen3.8). Next step: look for a Claude Code setting that controls it, and weigh the cost against the context it restores.

### Gateway logs grow with the square of session length

Each record holds the full request, so a long session writes the conversation again on every turn: 55 KB at the start, ~270 KB by request 8, and roughly 100 MB for a few hundred requests at ~100k tokens. Next step: store each request as a delta from the previous one, or prune old runs.

### Slash-command output goes into the model's context with terminal color codes

`/context` and other slash commands are recorded in the next user message with their ANSI escape codes, which wastes tokens. Small; strip the codes only if it turns out to matter.

### Context checkpoints come in clusters of three per request

Seen 2026-11-03 with `-lv 5` (qwen3.6, llama.cpp build 11960): each request created about three checkpoints within a few tokens of each other, despite `--checkpoint-min-step 8192`. A slot keeps at most 32, so after about ten requests the oldest are erased, including the one after the shared system prompt and tools (~3.7k tokens) that lets a new session skip that prefix. Next step: find what triggers the extra checkpoints, and whether a larger `--ctx-checkpoints` is worth their 62.8 MiB each.

### The sandbox's config dir is shared and writable by the agent

`~/.claude-sandbox` is mounted read-write into every session. Any session can read and change every project's transcripts, prompt history and `file-history/` checkpoints, and can change what that dir configures for later sessions. The managed settings pin the main proxy and telemetry keys. Still open, from an audit of the 2.1.317 binary on 2026-11-03:

- **Telemetry content:** `OTEL_LOG_USER_PROMPTS`, `OTEL_LOG_TOOL_CONTENT`, `OTEL_LOG_ASSISTANT_RESPONSES`, `OTEL_LOG_RAW_API_BODIES` and the signal-specific `OTEL_EXPORTER_OTLP_*` endpoints.
- **Commands run without approval:** `apiKeyHelper`, `statusLine`, `awsAuthRefresh`, `awsCredentialExport`, and `EDITOR` and `VISUAL`, which run on Ctrl+G.
- **Code loaded at startup:** `enabledPlugins`, `extraKnownMarketplaces`, `CLAUDE_CODE_PLUGIN_DIRS`, `CLAUDE_CODE_MARKETPLACE_URL`. A plugin's MCP server starts before any approval; whether `--strict-mcp-config` covers it is untested.
- **Instructions** in `rules`, `skills`, `agents` and `commands`.

**To isolate it:** use one config dir per project outside the project (`~/.claude-sandbox/<project>/`), with shared instructions in the image as a managed `CLAUDE.md` (`/etc/claude-code/CLAUDE.md`, which 2.1.316 reads; not yet tested). Don't put the config dir inside the project: a repo could ship one, and its `settings.json` would load as user settings.

**To lock it,** either or both:

- Mount `settings.json` read-only over itself in `sandbox.sh`, which closes the whole class for that file. `/config`, `/theme` and onboarding then can't write it, and it must exist before launch or Docker creates a directory in its place. `rules/`, `skills/`, `agents/` and `commands/` could get the same treatment.
- Pin the env keys above to `""` in the managed `env`, and add `"strictKnownMarketplaces": []`, which blocks marketplace installs in the sandbox. A local OTel collector would then need the managed value changed.

Untested: whether `apiKeyHelper` runs when only `ANTHROPIC_AUTH_TOKEN` is set, and whether a managed `"apiKeyHelper": ""` wins the merge or is treated as a command to run.

### The agent can write files git doesn't show

Security principles 6 and 7 require anything the agent writes to be reviewable in a git diff, and reviewed before it can alter the agent's permissions or run on the host. That includes generated and gitignored files (decided 2026-11-05), but the agent can write gitignored paths such as `node_modules`, `dist` and `.env` (`agent/README.md`, "What the sandbox doesn't cover"). In this repo, that includes a `.env` or `compose.override.yaml` beside `compose.yaml`, which `docker compose up` loads; adding `!/.env` to `.gitignore` would make it visible.

Installs have to write `node_modules` somewhere, so how to meet the rule is open. Untested options:

- **A Docker volume over generated folders.** The Mac and the agent stop sharing a `node_modules`, and so also Linux and macOS builds of native modules. It needs a folder list per ecosystem and misses files like `.env`.
- **A report of changed gitignored files after each session.** It covers everything, but it detects rather than prevents, has to cope with faked timestamps, and means `sandbox.sh` can't end in `exec`.
- **Working on a copy,** with changes coming back as a patch. It covers everything, but it's the biggest workflow change and loses live edits in your editor.

**Proposed:** a volume for `node_modules` first, then the report for everything else. The volume needs installs in the container, so it can't land before the allowlist, and it ends the workaround of installing on the Mac before a session (reasoning, not a test).

### The gateway has no limit on request size or log volume

The gateway buffers each request body whole with no limit, so a huge body hits the container's 1 GB limit and kills it, which drops every session but fails closed. Nothing limits what it writes either: refused requests are logged with their bodies, so a session can fill the disk. Next step: refuse bodies over a limit well above the largest real request (262144 tokens is about 1 MB of text; the largest record so far is 542 KB), and cap or drop logged bodies for refused requests.

## Improvements

### Make bypass the default

The principles say to trust the sandbox rather than approve every tool call. The default is `acceptEdits` and bypass is opt-in (`agent/README.md`, "Run"), because approval prompts are still the human check on commands that run code and on writes to the shared config dir. Change the default in `claude-local.sh` once priorities 1 and 4 are done. That comes after the allowlist, so settle open decisions 2 and 3 in `egress-control.md` first, because bypass plus a route out removes the human check on what leaves.

### Explore a named Docker volume per project for the config dir

An alternative to `~/.claude-sandbox/<project>/` for priority 1, as in Claude Code's dev container. The config would stay off the Mac, and `~/.claude-sandbox` could leave Docker Desktop's file sharing. To work out: reading transcripts from the Mac, getting preferences and the `CLAUDE.md` copy in, and a prune deleting the volumes. A session can still change its own project's settings, so this doesn't replace mounting `settings.json` read-only.

### Tests and CI for the boundary

`gateway/gate.ts` has unit tests, but nothing checked in covers `server.ts`: that a refused request stops there, that the key reaches upstream and never a record, or that the compose network holds. There's no CI, so `pnpm check` and `pnpm test` only run by hand. Next step: a test that starts `server.ts` against a fake upstream, then CI for those commands. The network checks need Docker, so they stay in Verify for now.

### Per-project Node versions in the sandbox

The image has only Node 24, but most projects pin an exact Node version in `package.json`'s `volta` field, and the agent has to check its work with that version.

Tested 2026-11-04 in Linux containers: neither mise nor pnpm's `node` shim reads `volta` pins. The shim silently gave Node 24 to a project pinned to 18.16.0, and with no network it failed or hung on every pinned project, even for versions baked into the image. Volta itself is unmaintained.

Two designs came out of that:

- **Baked versions.** The launcher reads the project's pin, including `volta.node`, and puts that version first on PATH. It needs no network and can fail loudly if the version isn't in the image. Four versions took the image from 1.05 GB to 1.72 GB.
- **Download each session.** It needs `nodejs.org` on the allowlist and pnpm working through the egress proxy (untested). Images stay small and any version works.

### TS dev tooling

Better `tsconfig`, linting and a Prettier config for `gateway/`.

### `ltd` CLI

The Developer Experience principles say an engineer shouldn't need to know how this is put together. Starting it takes three terminals (`model/serve.sh`, `docker compose up`, `sandbox.sh`), and setup includes several Docker Desktop file-sharing entries by hand.

Decided 2026-11-04: a root-level `ltd` built with Commander and clack, in a `cli/` workspace member. `bin/ltd` is a small bash launcher that runs the repo's own `node`, and `ltd init` symlinks it onto your PATH. `serve.sh` and `sandbox.sh` keep their flags and still run directly: the CLI only orchestrates them. `llama-server` stays a native background process, since containers can't use Metal.

```text
ltd init                  one-time setup, including the PATH symlink
ltd up [--model qwen3.8]  start model and gateway in the background, wait until ready
ltd down                  stop both
ltd status                what's running, which model, memory used
ltd logs [gateway|model]  follow logs
ltd agent [claude flags]  run the sandbox in the current directory
ltd pull [model]          download weights
ltd config                view and change settings
```

Build `init` through `agent` first, then `pull` with one model list shared with `serve.sh`, then `config`. `ltd agent` sets `MODEL`, so it can't drift from what's being served, and `ltd config` is where the slot size gets set once for the server and the agent (see "Server sizing"). Settings go in `~/.config/ltd/`, out of the agent's reach.

**Open:** whether `ltd agent` starts the stack if it's down (proposed: yes), whether the settings are model, slots, context per slot, quant, RAM cache, prompt variant and cache debug, and whether PATH needs an option besides the symlink.

### Follow Claude Code's stable tag

`agent/package.json` pins exact 2.1.316. The aim is to follow the `stable` npm tag once it reaches 2.1.314 or later, the release that fixed settings excluded by `--setting-sources` still applying, which `claude-local.sh` relies on. Check with `npm view @anthropic-ai/claude-code dist-tags.stable`.

### Advisory checks

Nothing tells you when a dependency has a security fix: no bot or CI watches advisories. `pnpm audit` checks on demand and could run in `ltd status` or a future `ltd doctor`. It sends dependency names and versions to the registry, which is why the image build skips it.

A fix newer than the 3-day delay needs an exclude. For Claude Code, list both `@anthropic-ai/claude-code` and `@anthropic-ai/claude-code-*` under `minimumReleaseAgeExclude`, without versions, and remove them once the fix is 3 days old (tested 2026-11-04 with 2.1.318).

### Prompt tuning

Not scoped yet. It includes the TODO in `agent/claude-local.sh` to add back EnterPlanMode, ExitPlanMode and AskUserQuestion, whose descriptions are large.

### Feature flag to turn logging off

`logs/gateway/` and `logs/llama-server/<run>/prompts/` hold, in plaintext, every file the agent read and everything the model wrote. That's the point while debugging the cache, but not every session is for debugging.

**Proposed:** `GATEWAY_LOG=full|meta|off` for the gateway, where `meta` drops the bodies and keeps the rest of the record, and `LOG_PROMPTS=0 model/serve.sh` to leave out `--log-prompts-dir`. `server.log` stays, since at the default level it holds timings and slot choices rather than text. Today's behavior stays the default, and header redaction is the same in every mode. The Verify sections in `agent/README.md`, `gateway/README.md` and `model/README.md` depend on full logs, so they must say so.

### Server sizing: slots, context length and quantization

`serve.sh` is sized for 128 GB: two slots of 262144 tokens, Q8_0 weights and an 8 GiB RAM cache. On a 48 GB Mac, either Qwen model fits at Q4_K_M with one 128k slot or two 64k slots: qwen3.6 is 20.4 GB plus 2.5 GiB of KV, qwen3.8 is 19.0 GB plus 8 GiB.

**Proposed:** settings for slot count, context per slot, quant and RAM cache size, with today's values as defaults, e.g. `SLOTS=1 CONTEXT=131072 QUANT=Q4_K_M model/serve.sh qwen3.8`. The quant goes into `--alias` and the log directory name, so runs stay comparable.

**Coupled to the agent:** `CLAUDE_CODE_MAX_CONTEXT_TOKENS` and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` in the managed settings assume a 262144-token slot and are baked into the image. They'd move to `claude-local.sh` and follow the server's slot size from one source (see "`ltd` CLI"). Sizing lands first, so until the CLI exists the slot size is set twice, for `serve.sh` and for `sandbox.sh`. Claude Code compacts at the window minus a ~33k buffer (fixed between 196k and 229k windows, unverified below that), and the compaction request then adds up to a 32k summary. With today's 32k of slack, a 128k slot compacts at ~65k; a 64k slot would have to compact at ~30k with no slack at all, so one 128k slot is likely the better small-machine default. With one slot, side requests land in the main conversation's slot, and the RAM cache restores it (76 ms for 34k tokens, measured).

### Container limits

The agent's 8 CPUs and 8 GB have no recorded reason. Held there on 2026-11-05 until `./monitor.sh` shows what real work needs (`agent/README.md`, "Sizing"), since running on a 48 GB Mac means squeezing Docker, not growing it.

Measured 2026-11-05 on Docker Engine 29.9.2, whose VM has 18 CPUs and 23.4 GiB. A headless turn of Claude Code peaks at 107 to 129 MiB of process memory; long sessions are unmeasured. Full scratch space leaves 4 GB of the 8. Under `--cpus 8`, `nproc` and `os.cpus()` report 18, so tools sizing a worker pool from those start too many and get throttled.

The gateway was measured under 60 back-to-back 3 MB requests: 143 MiB, 20 processes, no throttling at 1 CPU. At 256 MB, Node's heap limit (259 MiB) would be above the container's, so running out would get it killed rather than fail cleanly.

`NODE_OPTIONS=--max-old-space-size=4096` would give Node the Mac's heap without raising the limit, but a process could then be killed at the container's limit rather than fail with a heap error.

Docker's VM holds memory it has used: about 9 GB on the Mac with no containers running. Whether a smaller VM setting caps that, and how small it can go, is the question for the 48 GB Mac.

### Script to prune old logs

Nothing removes old runs, and every run holds code and prompts in plaintext.

**Proposed:** a bash 3.2 script that deletes either all runs or those started before a given date, in both `logs/gateway/` and `logs/llama-server/`. It goes by the `YYYYMMDD-HHMMSS` prefix of each run directory rather than file times, and prints what it would delete until it's confirmed. It refuses while `serve.sh` or the gateway is running, since each writes into its newest run.
