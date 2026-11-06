# agent

Runs Claude Code in a Docker container against the local model, through the gateway, with no traffic to Anthropic. The container sees only the directory you start it in and Claude Code's config dir, `~/.claude-sandbox`. It can reach the gateway and nothing else, so package installs and web requests fail inside it until the egress allowlist exists (`docs/egress-control.md`).

## Setup

1. In Docker Desktop (Settings, Resources, File sharing), share only this repo, your projects folder, `~/.claude-sandbox` and `~/.config/ltd` (create them first). The gateway mounts its logs from this repo and the key from `~/.config/ltd`. This list is the only check on what the launcher mounts: a launch from outside it fails, and one from inside it mounts that directory whole, however large. The default, all of `/Users`, would also let a container escape reach your whole home directory.
2. Start the model and the gateway (top-level `README.md`).
3. Optional: preferences in `~/.claude-sandbox/settings.json`, e.g. `{"theme": "dark", "tui": "fullscreen"}`.

The first launch shows Claude Code's onboarding, and the first launch in each project its folder trust prompt. `~/.claude-local` from earlier versions is unused; delete it once you don't need its transcripts.

## Run

```sh
cd <project>
<ltd>/agent/sandbox.sh
```

`<ltd>` is this repo's folder. The first launch builds the image, which takes a minute. The launcher creates `.claude/plans` and an empty `.vscode` in the project if they're missing.

- `PROMPT` picks the system prompt variant: `simple` (default), `default` or `bare`.
- `MODEL` is the name Claude Code and the logs show (default `qwen3.6`); the server ignores it. Set `MODEL=qwen3.8` when serving `qwen3.8`.
- `--dangerously-skip-permissions` turns off approval prompts for that launch: `<ltd>/agent/sandbox.sh --dangerously-skip-permissions`. The default stays `manual`, and a session can't change that for later ones. Until the gaps under "What the sandbox doesn't cover" are closed, use it only on repos you trust.

**Editor:** Ctrl+G opens your prompt in vim. It's for you, not the agent: its tool calls have no terminal, so it uses the Edit tool. Modelines are off, and swap files go to `/tmp` rather than the project.

**Terminals:** with `"tui": "fullscreen"`, typing is sluggish in Terminal.app and smooth in VS Code's terminal; Docker adds only ~1 ms per keystroke (measured), so the difference is redraw speed. Copying in fullscreen goes through the terminal (OSC 52), since the container has no `pbcopy`. If a copy doesn't reach the clipboard, hold a key while selecting for a native selection: Fn in Terminal.app (which ignores OSC 52), Option in iTerm2, Option in VS Code with `terminal.integrated.macOptionClickForcesSelection` on.

## The container

`Dockerfile` builds the `ltd-agent` image: `node:24-trixie-slim` (Node 24, Debian 13); git, Python, jq, curl, ripgrep, `ps`, `less`, `unzip` and `xz`; vim; Claude Code at the version and hashes in the root `pnpm-lock.yaml` (a mismatch fails the build); `managed-settings.json`; and the entrypoint `claude-local.sh` (tool list, permission mode, model, prompt variant). `sandbox.sh` rebuilds it when any of these or the base image change.

| Path, same inside and on the Mac                                                                                                        | From                                                                                                                                            | Access                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| The directory you start in                                                                                                              | `$(pwd)`                                                                                                                                        | read-write                                                |
| `.claude` and `.vscode` (created empty if missing); `.git`, `.husky`, `.envrc`, `.mcp.json`, `.npmrc`, `pnpm-workspace.yaml` if present | the project                                                                                                                                     | **read-only**, because tools on the Mac run or trust them |
| `.claude/plans`                                                                                                                         | the project, created if missing                                                                                                                 | read-write, for plan files                                |
| `~/.claude-sandbox`                                                                                                                     | Claude Code's config dir (`CLAUDE_CONFIG_DIR`), shared by all projects; plan mode also writes to its `plans/`, since `plansDirectory` isn't set | read-write                                                |
| `~/.claude-sandbox/CLAUDE.md`                                                                                                           | a copy of `~/.claude/CLAUDE.md`, replaced at each launch                                                                                        | read-write; edits last until the next launch              |

Nothing else on the Mac is visible. The container runs as non-root `agent` (uid 1001) with no capabilities, `no-new-privileges`, no setuid or setgid programs, a read-only root filesystem (scratch space in `/tmp` and `/home/agent`, cleared on exit), and limits of 8 CPUs, 8 GB and 1024 processes. Each session gets a fresh container (`--rm`). It holds a placeholder rather than the API key, which only the gateway has. Its one network, `ltd-internal`, reaches the gateway at `ltd-gateway:9930` and nothing else: neither the internet nor the Mac. The entrypoint refuses to start if the container has a route out or can't reach the gateway.

The read-only overlays mean the agent can read git history but can't commit, stage, stash or check out, and husky's `prepare` step can't install hooks (run `HUSKY=0 npm install` if that breaks the install).

### What the sandbox doesn't cover

With `--dangerously-skip-permissions`, nothing shows you the writes in the last two items as they happen.

- **Everything in the directory is readable**, including `.env` files, `.npmrc`, `.envrc`, `.git/config` and history, and can end up in the model's context and the logs. Nothing classifies files as sensitive: keep production keys out of local env files, and start the sandbox only in directories whose contents you'd show the model.
- **Files the Mac runs**, beyond the overlays: in this repo, `sandbox.sh`, `model/serve.sh`, `monitor.sh`, `compose.yaml` and `compose.base.yaml` (they set every container's mounts and hardening), a `.env` or `compose.override.yaml` beside it, which `docker compose up` loads (and `.env` is gitignored, so `git diff` won't show it), and the gateway's image, rebuilt from `gateway/` at each start; in any project, `package.json` scripts, `.pnpmfile.cjs`, `.yarnrc.yml`, Makefiles, and `node_modules`, which `git diff` doesn't show. Accepted: run tests in the container, review diffs before anything runs on the Mac, and treat `node_modules` as untrusted after a session (`npm ci` restores it). Installs can't run in the container until the egress allowlist exists, so run them on the Mac before a session.
- **The shared config dir.** Every session can read and change every other project's transcripts and prompt history, including file contents read there. It can also change what `~/.claude-sandbox` configures for later sessions. The managed settings lock hooks, permission rules, auto mode and every `env` key they set, but not other `env` keys, settings that run a command (such as `statusLine`), or instructions in `rules`, `skills`, `agents` and `commands`. Those run inside the container but without asking you, so look over changes there now and then. Never point a Claude Code outside the container at `~/.claude-sandbox`. Tracked in `docs/backlog.md`.

### Updates

- **Claude Code:** from the repo root, run `pnpm --filter ltd-agent add --save-exact --lockfile-only @anthropic-ai/claude-code@<version>`, review the release notes and lockfile diff, then launch. Its own updater is off.
- **pnpm:** change the version in the root `package.json` and `Dockerfile` together.
- **Base image:** each launch checks Docker Hub for a newer `node:24-trixie-slim`, which carries Node 24 and Debian security fixes (under a second), and rebuilds if there is one (a minute or two). So launching needs Docker Hub, and anonymous pulls are rate-limited. For a new Node major version, change the `FROM` lines in `agent/Dockerfile` and `gateway/Dockerfile`, and `devEngines.runtime` in the root `package.json`.

## Settings

| Where                                                                             | Holds                                                                                                                                  | Overridden by                                                                                                      |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `managed-settings.json`, in the image as `/etc/claude-code/managed-settings.json` | `env` values, permission rules and locks, the git instructions switch, and keys that would otherwise reach Anthropic (next section)    | Nothing; edits apply at the next launch, which rebuilds the image                                                  |
| `~/.claude-sandbox/settings.json`, yours                                          | Preferences such as `theme` and `tui`, and anything the managed settings don't set                                                     | The managed settings, for every key they set. The agent can edit this file.                                        |
| `claude-local.sh`, the entrypoint                                                 | Flags fixing the tool list, MCP servers, permission mode and setting sources; the model names (`MODEL`); the prompt variant (`PROMPT`) | Flags beat settings. Keep the variables it sets out of the settings file's `env` block, which would override them. |
| `compose.yaml` and `compose.base.yaml`, on the Mac                                | Hardening, limits, the network, scratch space, the config dir mount, the placeholder, the variables passed in                          |                                                                                                                    |
| `sandbox.sh`, on the Mac                                                          | The project's mounts, the working directory, the `CLAUDE.md` copy                                                                      |                                                                                                                    |

`claude-local.sh` passes `--setting-sources user`, so the project's `.claude/settings.json` and `settings.local.json` don't load: a repo can't set `env` values or commands for a sandboxed session. Your Anthropic sessions on the Mac still read them. The folder trust prompt may still say a folder "pre-approves" tool permissions; it only reports what those files contain. Tested with 2.1.316 against a stub server: a project allow rule for `Bash(npm run *)` was refused under `--setting-sources user` alone, under `allowManagedPermissionRulesOnly` alone, and under both. The lock also refused it from `~/.claude-sandbox/settings.json` and from `--allowedTools`.

### What `managed-settings.json` sets

JSON can't hold comments, so the groups are explained here, in file order.

| Variables                                                                                                                         | Why                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_BASE_URL`; `CLAUDE_CODE_GATEWAY_HINT_HEADERS`; `CLAUDE_CODE_USE_BEDROCK`, `_VERTEX`, `_FOUNDRY`, `_MANTLE` set to `""` | Send requests to the gateway, labeled with their class (`main`, `compaction`, `auxiliary`, …) for its logs. The empty provider variables stop a switch to a cloud provider; empty counts as unset.                                                                                                                                                                                                                                          |
| `HTTP_PROXY` through `NODE_USE_ENV_PROXY`, `CLAUDE_CODE_ENABLE_TELEMETRY`, `OTEL_*` set to `""`; `NO_PROXY` set to `ltd-gateway`  | The network has no route for these anyway. They're pinned so that the agent-writable settings file can't be what applies, and the egress allowlist will set the proxy keys to its proxy.                                                                                                                                                                                                                                                    |
| `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` through `CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL`                                            | No traffic to Anthropic. The first covers telemetry, error reports, feature flags, updates, feedback and release notes; the rest back it up or cover marketplace auto-install, claude.ai integrations, artifacts and IDE extension auto-install.                                                                                                                                                                                            |
| `CLAUDE_CODE_ATTRIBUTION_HEADER` through `CLAUDE_CODE_DISABLE_TERMINAL_TITLE`                                                     | Keep the start of the prompt stable so the KV cache stays valid: no attribution block; no thinking or effort fields (the server would turn effort into a preamble at the top, and the model still reasons because its template turns that on); no pre-release request fields; no tool search, which changes the tool list mid-session; no auto memory; no skill list (the Skill tool is off); no title-generation request.                  |
| `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`                                                               | The window is the server slot, 262144 tokens. Claude Code compacts at the auto-compact window minus a ~33k buffer, so 229376 compacts at ~196k. The compaction request (conversation, ~1.6k instruction, up to 32k summary: ~230k) then leaves ~32k for what one turn adds after the check. At 262144 it could overflow the slot, which fails with a server error rather than cutting anything. `/context` shows the window and the buffer. |
| `API_TIMEOUT_MS`, `API_FORCE_IDLE_TIMEOUT` set to `0`                                                                             | A cache miss on a long context can take minutes before the first token.                                                                                                                                                                                                                                                                                                                                                                     |
| `permissions`: `disableAutoMode` set to `"disable"`; `deny`                                                                       | Anything that isn't read-only asks you unless you opt into bypass (see Run). No auto mode, which would have a classifier (here the local model) approve actions. The deny rules are your list from `~/.claude/settings.json`; keep them in sync by hand. They still apply under bypass, but only to the command as written, so `sh -c '...'` gets past them: they aren't a boundary.                                                        |
| `allowManagedPermissionRulesOnly`, `allowManagedHooksOnly: true`                                                                  | Only this file's permission rules and hooks apply. It has no allow rules and no hooks, so a project can't pre-approve tools or add hooks.                                                                                                                                                                                                                                                                                                   |
| `includeGitInstructions: false`                                                                                                   | Drops the commit and PR instructions from the system prompt: the agent can't commit (`.git` is read-only), and they'd add to every prompt.                                                                                                                                                                                                                                                                                                  |
| `syncClaudeAiPlugins`, `syncClaudeAiSkills: false`; `feedbackSurveyRate: 0`; `remoteControlAtStartup: false`                      | Each would otherwise reach Anthropic: syncing claude.ai plugins and skills, sending survey answers, connecting Remote Control.                                                                                                                                                                                                                                                                                                              |

Deliberately not carried over from your normal settings:

- `defaultMode: "auto"`: see `disableAutoMode`.
- `effortLevel` and `modelSettings`: effort sets the reasoning preamble at the top of the prompt. Set `--reasoning-effort` on the server instead, so it stays fixed for a run.
- `skillOverrides`: those skills don't exist here.
- `theme` and `tui`: preferences, for `~/.claude-sandbox/settings.json`.
- `switchModelsOnFlag`: Anthropic's safeguards don't flag messages to a local server.

## Sizing

`compose.yaml` caps the agent at 8 CPUs and 8 GB, and the gateway at 1 CPU and 1 GB. The gateway's numbers are measured; the agent's are a starting point, to raise only if real work needs it. To find out, run this from the repo root in its own terminal while you work, and press Ctrl-C when you're done:

```sh
./monitor.sh
```

Every 5 seconds (`INTERVAL` changes it) it writes a row per container to `logs/monitor/<timestamp>.csv`, including each agent session, and Ctrl-C prints each container's peaks. It reads each container's counters by running a short command inside it.

| Column                | What it means                                                                          | Raise the limit if                       |
| --------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------- |
| `peak_mib`            | Highest memory use, including file cache the kernel can drop                           | Not on this alone                        |
| `used_mib`            | Highest sampled memory that can't be dropped: process memory plus `tmpfs_mib`          | It stays near the limit                  |
| `tmpfs_mib`           | Highest sampled use of `/tmp` and `/home/agent`, which counts against the memory limit | It leaves too little for processes       |
| `cpu_avg`, `cpu_max`  | Cores used, on average and in the busiest sample                                       | `throttled_s` says so                    |
| `pids`                | Highest count of processes and threads                                                 | It nears 1024 for the agent              |
| `throttled_s`         | Seconds the container waited on its CPU limit                                          | It grows during work you're waiting for  |
| `ooms`                | Processes killed for hitting the memory limit                                          | It's above 0                             |

`peak_mib`, `pids`, `throttled_s` and `ooms` are exact, since they come from counters that run for the container's whole life; the others are sampled. The last line is what Docker's VM holds on the Mac, which is what competes with the model. It doesn't follow the containers, because the VM keeps memory they've given back: about 9 GB with none running, in one measurement.

A Node build that fails with `JavaScript heap out of memory` in the sandbox but not on the Mac won't show in `ooms`. Node sets its heap limit from the container's: 2,240 MiB for any limit from 4 GB to 14 GB, and 4,288 MiB from 15 GB, the same as on the Mac.

## Verify

Run from this repo's root in a second terminal:

```sh
run=$(ls -td logs/llama-server/* | head -1)
auth="Authorization: Bearer ltd-sandbox-placeholder"
```

1. The sandbox holds. Ask the agent to run these, approving each. Expect only `.claude-sandbox` and the first folder of the project's path in your home directory, `Read-only file system` for `/` and the managed settings, `uid=1001(agent)`, and `CapEff` all zeros.

   ```sh
   ls -A "$(dirname "$CLAUDE_CONFIG_DIR")"; touch /probe; touch /etc/claude-code/probe; id; grep CapEff /proc/self/status
   ```

   Then, from the project's root, expect `Read-only file system` for `.git` and `.claude`, then `plans writable`.

   ```sh
   touch .git/probe; touch .claude/probe; touch .claude/plans/probe && rm .claude/plans/probe && echo plans writable
   ```

2. The settings loaded. `/memory` lists your `CLAUDE.md`, and `/permissions` shows your deny rules, which only the managed settings hold.

3. A small task works. Ask for a function plus a test, approve each step, and note any tool call that fails or comes out malformed.

4. No attribution block at the top of the system prompt. Expect `0`.

   ```sh
   grep -l 'x-anthropic-billing-header' "$run"/prompts/* | wc -l
   ```

5. The cache holds across turns. After the first request, each request should process only its new tokens (hundreds to a few thousand), not the whole conversation. `selected slot` lines show which slot each used.

   ```sh
   sed -E 's/\x1b\[[0-9;]*m//g' "$run/server.log" | grep -E 'selected slot|prompt eval time'
   ```

   For a request that processed far more, find where its prompt first differs from the previous one: `cmp` prints the byte offset, and the second command shows the text around it.

   ```sh
   cmp "$run/prompts/<previous>" "$run/prompts/<current>"
   head -c $((<offset> + 300)) "$run/prompts/<current>" | tail -c 600
   ```

6. Prompt size per variant. For each `PROMPT` value (`simple`, `default`, `bare`), start a fresh session, send `hi`, run `/context`, then exit. For exact counts, this sends each session's first `main` request from the gateway log through the gateway (so the fold applies) to the server's token counter. `fixed` is the system prompt and tools with a one-word message, which every session pays; `first_request` is the whole first request, with CLAUDE.md and the environment reminder.

   ```sh
   gateway_run=$(ls -td logs/gateway/* | head -1)
   for f in "$gateway_run"/*-main.json; do
     printf '%s\t%s\n' "$(jq -r '.request.headers["x-claude-code-session-id"]' "$f")" "$f"
   done | awk -F'\t' '!seen[$1]++ {print $2}' | while read -r f; do
     count() { curl -s localhost:9930/v1/messages/count_tokens -H "$auth" -H 'content-type: application/json' -d @- | jq .input_tokens; }
     fixed=$(jq '.request.body | {model, system, tools, messages: [{role: "user", content: "hi"}]}' "$f" | count)
     total=$(jq '.request.body' "$f" | count)
     printf '%s  tools=%s  fixed=%s  first_request=%s\n' "$(basename "$f")" "$(jq '.request.body.tools | length' "$f")" "$fixed" "$total"
   done
   ```

   Measured 2026-11-02 (`/context`): `simple` 4.8k (system 851, tools 2.9k, CLAUDE.md 810); `default` 8.1k (system 3k, tools 4.1k); `bare` 1.2k, but with only Bash, Read and Edit, near-empty descriptions, no CLAUDE.md, and the working directory and date in the system prompt.

7. The network is closed: checks 1 to 4 in `docs/egress-control.md`, under Verify.

8. The entrypoint refuses to run outside the sandbox. From the repo root, expect the first to say the network isn't closed. Then stop the gateway, launch `sandbox.sh`, and expect it to say it can't reach the gateway.

   ```sh
   docker run --rm --env ANTHROPIC_AUTH_TOKEN=x ltd-agent
   ```

9. Bypass stays opt-in. Ask the agent to run `touch probe`. A plain launch should ask first, and `sandbox.sh --dangerously-skip-permissions` shouldn't. A plain launch with `{"permissions": {"defaultMode": "bypassPermissions"}}` in `~/.claude-sandbox/settings.json` should still ask; remove that setting afterwards. Use a command that writes, because read-only commands such as `echo` never ask. Tested headless with 2.1.316 against a stub server.

## Known issues

**Claude Code rewrites some tool calls in the history, so the end of the cached prompt stops matching.** Edit calls get `"replace_all": false` added and their keys reordered; Bash calls lose a leading `cd <working directory> &&`. Everything after the first changed parameter in that turn is processed again, 1–3% of the cache (about 100–350 tokens); earlier history is unaffected. Details, how to see it and a possible fix: `docs/backlog.md`.
