# agent

Runs Claude Code in a Docker container against the local model, through the gateway, with no traffic to Anthropic. The container sees only the directory you start it in and Claude Code's config dir, `~/.claude-sandbox`. It can reach the gateway and nothing else, so package installs and web requests fail inside it until the egress allowlist exists (`docs/egress-control.md`).

## Setup

Follow the [root README](../README.md#setup). Docker Desktop's file-sharing list is the only check on what the launcher mounts: a launch from outside it fails, and one from inside it mounts that directory whole, however large. Keeping the default, all of `/Users`, would also let a container escape reach your whole home directory.

Preferences go in `~/.claude-sandbox/settings.json`, e.g. `{"theme": "dark", "tui": "fullscreen"}`. It's read-only in the container, so edit it on the Mac: `/theme` and `/config` changes aren't saved, and no error appears. Add `"skipDangerousModePermissionPrompt": true` to skip the bypass warning, which otherwise shows at every launch. Sandbox-only instructions go in `~/.claude-sandbox/rules/`, also read-only.

## Run

```sh
cd <project>
<ltd>/agent/sandbox.sh
```

`<ltd>` is this repo's folder. Don't start the sandbox in it: nothing protects the compose files, `sandbox.sh` or `managed-settings.json`, and an agent's edits to them apply at the next launch. The launcher creates `.claude/plans` and an empty `.vscode` in the project if they're missing.

- `PROMPT` picks the system prompt variant: `simple` (default) or `default`.
- `MODEL` is the name Claude Code and the logs show (default `qwen3.6`); the server ignores it. Set `MODEL=qwen3.8` when serving `qwen3.8`.
- Permissions default to `acceptEdits`. Edits and file commands such as `touch`, `mv` and `sed -i` inside the project run without asking. Commands that run code, anything outside the project, `.claude`, `.vscode`, `.git`, `.husky`, `.envrc`, `.mcp.json` and `.npmrc` ask.
- `--dangerously-skip-permissions` turns off those prompts for that launch. A session can't change the default for later ones. Until the gaps under "What the sandbox doesn't cover" are closed, use it only on repos you trust.

**Editor:** Ctrl+G opens your prompt in vim. It's for you, not the agent, whose tool calls have no terminal. Modelines are off, and swap files go to `/tmp`.

**Terminals:** with `"tui": "fullscreen"`, typing is sluggish in Terminal.app and smooth in VS Code's terminal. That's redraw speed: Docker adds only ~1 ms per keystroke. Fullscreen copies through the terminal (OSC 52), since the container has no `pbcopy`. If a copy doesn't reach the clipboard, hold a key while selecting for a native selection: Fn in Terminal.app (which ignores OSC 52), Option in iTerm2, or Option in VS Code with `terminal.integrated.macOptionClickForcesSelection` on.

## The container

`Dockerfile` builds the `ltd-agent` image from `node:24-trixie-slim`, with everyday tools plus Claude Code and pnpm at the versions and hashes in the root `pnpm-lock.yaml` (a mismatch fails the build). The image's pnpm is that locked copy; the unpinned one the build itself uses stays in the build stage with the install tree. The agent uses pnpm to run project scripts (`pnpm run`, `pnpm exec`, `pnpm --filter`); `pnpm install` still fails inside the sandbox until the egress allowlist exists, so installs stay a Mac-side step. `sandbox.sh` rebuilds the image when anything in the Dockerfile or the base image changes.

Paths are the same inside and on the Mac:

- **The directory you start in:** read-write.
- **`.claude` and `.vscode`,** created empty if missing, and **`.git`, `.husky`, `.envrc`, `.mcp.json`, `.npmrc` and `pnpm-workspace.yaml`** if present: read-only, because tools on the Mac run or trust them.
- **`.claude/plans`,** created if missing: read-write, for plan files.
- **`~/.claude-sandbox`,** Claude Code's config dir (`CLAUDE_CONFIG_DIR`), shared by all projects: read-write.
- **`~/.claude-sandbox/settings.json`, `rules/` and `CLAUDE.md`:** read-only, because they load by themselves in every later session. `CLAUDE.md` is a copy of `~/.claude/CLAUDE.md`, replaced at each launch.

Nothing else on the Mac is visible. The container runs as non-root `agent` (uid 1001) with no capabilities, `no-new-privileges`, no setuid or setgid programs, a read-only root filesystem (scratch space in `/tmp` and `/home/agent`, cleared on exit), and limits of 8 CPUs, 8 GB and 1024 processes. Each session gets a fresh container. It holds a placeholder rather than the API key, which only the gateway has. Its one network, `ltd-internal`, reaches the gateway at `ltd-gateway:9930` and nothing else: neither the internet nor the Mac. The entrypoint refuses to start if the container has a route out or can't reach the gateway.

The read-only `.git` means the agent can read history but can't commit, stage, stash or check out.

### What the sandbox doesn't cover

Project edits don't ask, so nothing shows you writes to files the Mac runs as they happen, and gitignored ones such as `.env` and `node_modules` don't appear in `git diff` afterwards either. With `--dangerously-skip-permissions`, the same goes for the shared config dir.

- **Everything in the directory is readable**, including `.env` files, `.npmrc`, `.envrc`, `.git/config` and history, and can end up in the model's context and the logs. Keep production keys out of local env files, and start the sandbox only in directories whose contents you'd show the model.
- **Files the Mac runs**, beyond the overlays. In this repo: `sandbox.sh`, `model/serve.sh`, `monitor.sh`, `compose.yaml` and `compose.base.yaml`, a `.env` or `compose.override.yaml` beside them and `gateway/.env`, which `docker compose up` loads (`.env` files are gitignored, so `git diff` won't show them), and the gateway's image, rebuilt from `gateway/` at each start. In any project: `package.json` scripts, `.pnpmfile.cjs`, `.yarnrc.yml`, Makefiles, and `node_modules`, which `git diff` doesn't show. Accepted: run tests in the container, review diffs before anything runs on the Mac, and treat `node_modules` as untrusted after a session (`npm ci` restores it). Installs can't run in the container until the egress allowlist exists, so run them on the Mac before a session.
- **The shared config dir.** Every session can read and change every other project's transcripts and prompt history, including file contents read there. `settings.json`, `rules/` and `CLAUDE.md` are read-only, but the rest of `~/.claude-sandbox` isn't, including `.claude.json`, `skills`, `agents` and `commands`. Never point a Claude Code outside the container at `~/.claude-sandbox`. Accepted in `docs/backlog.md`.
- **Approved commands run what the agent wrote.** Edits don't ask, so `npm test` runs whatever `package.json` and the tests say by then, and that code can write to the shared config dir without the prompt a direct write gets. Check the diff before approving a command that runs project code.

### Updates

- **Claude Code:** from the repo root, run `pnpm --filter ltd-agent add --save-exact --lockfile-only @anthropic-ai/claude-code@<version>`, review the release notes and lockfile diff, then launch. Its own updater is off.
- **pnpm:** the copy the agent runs is a dependency of `ltd-agent`, so update it like Claude Code: `pnpm --filter ltd-agent add --save-exact --lockfile-only pnpm@<version>`. The copies that build the images and run installs on the Mac come from npm, so they have no lockfile entry: change their version in the root `mise.toml`, `agent/Dockerfile` and `gateway/Dockerfile` together, and keep them on the same version as the pin.
- **Base image:** each launch checks Docker Hub for a newer `node:24-trixie-slim`, which carries Node 24 and Debian security fixes, and rebuilds if there is one. So launching needs Docker Hub, and anonymous pulls are rate-limited. For a new Node major version, change the `FROM` lines in `agent/Dockerfile` and `gateway/Dockerfile`, and `node` in the root `mise.toml`.

## Settings

- **`managed-settings.json`**, in the image as `/etc/claude-code/managed-settings.json`, outranks every other settings file. Edits apply at the next launch, which rebuilds the image.
- **`~/.claude-sandbox/settings.json`** holds your preferences and anything the managed settings don't set. It's read-only in the container.
- **`claude-local.sh`**, the entrypoint, passes flags fixing the tool list, MCP servers, permission mode and setting sources, and sets the model names and prompt variant. Flags beat settings. Keep the variables it sets out of the settings file's `env` block, which would override them.
- **`compose.yaml`, `compose.base.yaml` and `sandbox.sh`**, on the Mac, set up the container around it.

`claude-local.sh` passes `--setting-sources user`, so the project's `.claude/settings.json` and `settings.local.json` don't load: a repo can't set `env` values or commands for a sandboxed session. The folder trust prompt may still say a folder "pre-approves" tool permissions; it only reports what those files contain. Tested with 2.1.316 against a stub server: a project allow rule for `Bash(npm run *)` was refused under `--setting-sources user` alone, `allowManagedPermissionRulesOnly` alone and both, and the lock also refused it from `~/.claude-sandbox/settings.json` and `--allowedTools`.

### What `managed-settings.json` sets

JSON can't hold comments, so the groups are explained here, in file order.

- **Gateway:** `ANTHROPIC_BASE_URL` and `CLAUDE_CODE_GATEWAY_HINT_HEADERS` send requests to the gateway, labeled with their class for its logs. `CLAUDE_CODE_USE_BEDROCK`, `_VERTEX`, `_FOUNDRY` and `_MANTLE` are set to `""`, which counts as unset, to stop a switch to a cloud provider.
- **Proxies and telemetry:** `HTTP_PROXY` through `NODE_USE_ENV_PROXY`, `CLAUDE_CODE_ENABLE_TELEMETRY` and `OTEL_*` are set to `""`, and `NO_PROXY` to `ltd-gateway`. The network has no route for these anyway; they're pinned so the settings file can't be what applies. An empty variable is still set in the agent's shell, but curl, npm, pip and Go treat it as unset.
- **No traffic to Anthropic:** `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` covers telemetry, error reports, feature flags, updates, feedback and release notes. The keys after it, through `CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL`, back it up or cover marketplace auto-install, claude.ai integrations, artifacts and IDE extension auto-install.
- **A stable start of the prompt,** so the KV cache stays valid, from `CLAUDE_CODE_ATTRIBUTION_HEADER` through `CLAUDE_CODE_DISABLE_TERMINAL_TITLE`: no attribution block; no thinking or effort fields (the server would turn effort into a preamble at the top, and the model still reasons because its template turns that on); no pre-release request fields; no tool search, which changes the tool list mid-session; no auto memory; no skill list (the Skill tool is off); no title-generation request. To set effort, use `--reasoning-effort` on the server, so it stays fixed for a run.
- **Context size:** `CLAUDE_CODE_MAX_CONTEXT_TOKENS` is the server slot, 131072 tokens. Claude Code compacts at `CLAUDE_CODE_AUTO_COMPACT_WINDOW` minus a 33k buffer, so ~98k. The window can't go above the slot setting or below 100000; Claude Code changes other values without saying so. The buffer is the room to compact in: the compaction request is the last main request plus ~1.6k of instruction, leaving out the newest round, so ~31k stays free for the summary however large the last tool result was, and a normal response keeps its full 32k. A summary that runs out of room is cut off, and Claude Code retries, then carries on uncompacted. A prompt over the slot gets a `400`, which ends the turn. Tested with 2.1.316 against a stub server, and against `llama-server` for its two responses. `/context` shows the window and the buffer.
- **Timeouts:** `API_TIMEOUT_MS` and `API_FORCE_IDLE_TIMEOUT` are `0`, since a cache miss on a long context can take minutes before the first token, and the gateway sends no response headers until it arrives. `CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS` stays unset, since it arms a watchdog on those headers.
- **`permissions`:** `disableAutoMode` rules out auto mode, which would have a classifier (here the local model) approve actions. The `deny` rules block `aws`, `terraform`, `gh`, database clients and git commands that change state. They still apply under bypass, but only to the command as written, so `sh -c '...'` gets past them: they aren't a boundary.
- **`allowManagedPermissionRulesOnly`, `allowManagedHooksOnly`:** only this file's permission rules and hooks apply. It has no allow rules and no hooks, so a project can't pre-approve tools or add hooks.
- **`includeGitInstructions: false`** drops the commit and PR instructions from the system prompt: the agent can't commit, and they'd add to every prompt.
- **`plansDirectory`** puts plan files in the project's writable `.claude/plans` rather than the config dir shared by all projects. A direct write there still asks, because Claude Code protects `.claude`. Tested with 2.1.316 against a stub server.
- **`syncClaudeAiPlugins`, `syncClaudeAiSkills`, `feedbackSurveyRate`, `remoteControlAtStartup`** are off, since each would otherwise reach Anthropic.

## Sizing

`compose.yaml` caps the agent at 8 CPUs and 8 GB, and the gateway at 1 CPU and 1 GB. The gateway's numbers were measured before it moved to Fastify, and not since; the agent's are a starting point, to raise only if real work needs it. To find out, run this from the repo root in its own terminal while you work, and press Ctrl-C when you're done:

```sh
./monitor.sh
```

Every 5 seconds (`INTERVAL` changes it) it writes a row per container, including each agent session, to `logs/monitor/<timestamp>.csv`. Ctrl-C prints each container's peaks:

| Column               | What it means                                                                          | Raise the limit if                      |
| -------------------- | -------------------------------------------------------------------------------------- | --------------------------------------- |
| `peak_mib`           | Highest memory use, including file cache the kernel can drop                           | Not on this alone                       |
| `used_mib`           | Highest sampled memory that can't be dropped: process memory plus `tmpfs_mib`          | It stays near the limit                 |
| `tmpfs_mib`          | Highest sampled use of `/tmp` and `/home/agent`, which counts against the memory limit | It leaves too little for processes      |
| `cpu_avg`, `cpu_max` | Cores used, on average and in the busiest sample                                       | `throttled_s` says so                   |
| `pids`               | Highest count of processes and threads                                                 | It nears 1024 for the agent             |
| `throttled_s`        | Seconds the container waited on its CPU limit                                          | It grows during work you're waiting for |
| `ooms`               | Processes killed for hitting the memory limit                                          | It's above 0                            |

`peak_mib`, `pids`, `throttled_s` and `ooms` are exact, since they come from counters that run for the container's whole life; the others are sampled. The last line is what Docker's VM holds on the Mac, which is what competes with the model. It doesn't follow the containers, because the VM keeps memory they've given back.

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

2. The settings loaded. `/memory` lists your `CLAUDE.md`, and `/permissions` shows the deny rules, which only the managed settings hold.

3. A small task works. Ask for a function plus a test, approve what it asks, and note any tool call that fails or comes out malformed.

4. No attribution block at the top of the system prompt. Expect `0`.

   ```sh
   grep -l 'x-anthropic-billing-header' "$run"/prompts/* | wc -l
   ```

5. The cache holds across turns. After the first request, each request should process only its new tokens (hundreds to a few thousand). `selected slot` lines show which slot each used.

   ```sh
   sed -E 's/\x1b\[[0-9;]*m//g' "$run/server.log" | grep -E 'selected slot|prompt eval time'
   ```

   For a request that processed far more, find where its prompt first differs from the previous one: `cmp` prints the offset, and the second command shows the text around it.

   ```sh
   cmp "$run/prompts/<previous>" "$run/prompts/<current>"
   head -c $((<offset> + 300)) "$run/prompts/<current>" | tail -c 600
   ```

6. Prompt size per variant. For each `PROMPT` value, start a fresh session, send `hi`, run `/context`, then exit. For exact counts, with the gateway at `GATEWAY_LOG_LEVEL=trace`, this sends each session's first `main` request through the gateway to the server's token counter. The class and session are on the request's `client request` line and the body on its `client request body` line, matched by `reqId`. `fixed` is the system prompt and tools with a one-word message; `first_request` is the whole first request, with CLAUDE.md and the environment reminder. The gateway's count_tokens route accepts only the model, system prompt, tools and messages, so both send just those.

   ```sh
   count() { curl -s localhost:9930/anthropic/v1/messages/count_tokens -H "$auth" -H 'anthropic-version: 2023-06-01' -H 'content-type: application/json' -d @- | jq .input_tokens; }
   jq -c -s '(map(select(.msg == "client request body") | {key: .reqId, value: .clientRequestBody}) | from_entries) as $bodies
     | map(select(.msg == "client request" and .clientRequestHeaders["x-claude-code-request-class"] == "main"))
     | group_by(.clientRequestHeaders["x-claude-code-session-id"]) | map(.[0])
     | sort_by(.time) | .[] | {time, body: $bodies[.reqId]}' logs/gateway/gateway.jsonl | while read -r f; do
     fixed=$(printf '%s\n' "$f" | jq '.body | {model, system, tools, messages: [{role: "user", content: "hi"}]}' | count)
     total=$(printf '%s\n' "$f" | jq '.body | {model, system, tools, messages}' | count)
     printf '%s  tools=%s  fixed=%s  first_request=%s\n' "$(printf '%s\n' "$f" | jq -r .time)" "$(printf '%s\n' "$f" | jq '.body.tools | length')" "$fixed" "$total"
   done
   ```

   Measured 2026-11-02 (`/context`): `simple` 4.8k (system 851, tools 2.9k, CLAUDE.md 810); `default` 8.1k (system 3k, tools 4.1k).

7. The network is closed: checks 1 to 4 in `docs/egress-control.md`, under Verify.

8. The entrypoint refuses to run outside the sandbox. Expect this to say the network isn't closed. Then stop the gateway, launch `sandbox.sh`, and expect it to say it can't reach the gateway.

   ```sh
   docker run --rm --env ANTHROPIC_AUTH_TOKEN=x ltd-agent
   ```

9. Bypass stays opt-in. Ask the agent to run `node -e 1`. A plain launch should ask first, and `sandbox.sh --dangerously-skip-permissions` shouldn't. A plain launch with `{"permissions": {"defaultMode": "bypassPermissions"}}` in `~/.claude-sandbox/settings.json` should still ask; remove that setting afterwards. Use a command that runs code, because read-only commands and file commands such as `touch` in the project never ask. Tested headless with 2.1.316 against a stub server.

10. The shared config is read-only. Ask the agent to run this, approving it. Expect `Read-only file system` three times.

    ```sh
    touch "$CLAUDE_CONFIG_DIR/settings.json"; touch "$CLAUDE_CONFIG_DIR/CLAUDE.md"; touch "$CLAUDE_CONFIG_DIR/rules/probe"
    ```
