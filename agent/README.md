# agent

Runs Claude Code in a Docker container against the local model, through the gateway, with no traffic to Anthropic. The container sees only the directory you start it in and Claude Code's config dir, `~/.claude-sandbox`. It reaches only the gateway and the egress proxy, so package installs and other web requests go through the proxy's allowlist ([`egress/README.md`](../egress/README.md)).

## Setup

Follow the [root README](../README.md#setup). Docker Desktop's file-sharing list is the only check on what the launcher mounts: a launch from outside it fails, and one from inside it mounts that directory whole, however large. Keeping the default, all of `/Users`, would also let a container escape reach your whole home directory.

Copy the starting files from [`claude-sandbox.example/`](claude-sandbox.example/README.md) into `~/.claude-sandbox`: `settings.json` for your preferences, and `rules/sandbox.md`, which tells the agent what the sandbox allows, the network included. Both are read-only in the container, so edit them on the Mac: `/theme` and `/config` changes aren't saved, and no error appears. Other sandbox-only instructions go in `~/.claude-sandbox/rules/` too.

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

`Dockerfile` builds the `ltd-agent` image from `node:24-trixie-slim`, with everyday tools and Claude Code at the version and hashes in the root `pnpm-lock.yaml` (a mismatch fails the build). `sandbox.sh` rebuilds it when anything in it or the base image changes.

Paths are the same inside and on the Mac:

- **The directory you start in:** read-write.
- **`.claude` and `.vscode`,** created empty if missing, and **`.git`, `.husky`, `.envrc`, `.mcp.json`, `.npmrc` and `pnpm-workspace.yaml`** if present: read-only, because tools on the Mac run or trust them.
- **`.claude/plans`,** created if missing: read-write, for plan files.
- **`~/.claude-sandbox`,** Claude Code's config dir (`CLAUDE_CONFIG_DIR`), shared by all projects: read-write.
- **`~/.claude-sandbox/settings.json`, `rules/` and `CLAUDE.md`:** read-only, because they load by themselves in every later session. `CLAUDE.md` is a copy of `~/.claude/CLAUDE.md`, replaced at each launch.

One path differs: the egress proxy's CA certificate, `egress/certs/ca.pem` in this repo, is mounted read-only at `/etc/ltd-egress/ca.pem`. The proxy writes a new one at each start. Its `pnpm start` on the Mac overwrites it too, so run `docker compose restart egress` afterwards for the sandbox to trust the container again.

Nothing else on the Mac is visible. The container runs as non-root `agent` (uid 1001) with no capabilities, `no-new-privileges`, no setuid or setgid programs, a read-only root filesystem (scratch space in `/tmp` and `/home/agent`, cleared on exit), and limits of 8 CPUs, 8 GB and 1024 processes. Each session gets a fresh container. It holds a placeholder rather than the API key, which only the gateway has. Its two networks are internal: `ltd-agent-gateway` to the gateway at `ltd-gateway:4283`, and `ltd-agent-egress` to the egress proxy at `ltd-egress:3948`. It reaches neither the internet nor the Mac except through the proxy. The entrypoint refuses to start if the container has a route out, can't reach the gateway or the egress proxy, or has no egress CA certificate.

The read-only `.git` means the agent can read history but can't commit, stage, stash or check out.

### What the sandbox doesn't cover

Project edits don't ask, so nothing shows you writes to files the Mac runs as they happen, and gitignored ones such as `.env` and `node_modules` don't appear in `git diff` afterwards either. With `--dangerously-skip-permissions`, the same goes for the shared config dir.

- **Everything in the directory is readable**, including `.env` files, `.npmrc`, `.envrc`, `.git/config` and history, and can end up in the model's context and the logs. Keep production keys out of local env files, and start the sandbox only in directories whose contents you'd show the model.
- **Files the Mac runs**, beyond the overlays. In this repo: `sandbox.sh`, `model/serve.sh`, `monitor.sh`, `compose.yaml` and `compose.base.yaml`; a `.env` or `compose.override.yaml` beside them, plus `gateway/.env` and `egress/.env`, which `docker compose up` loads (gitignored, so `git diff` won't show them); and the gateway's, the proxy's and the guards' images, rebuilt from `gateway/`, `egress/` and `guard/` at each start, the proxy's allowlist and the guards' rules included. In any project: `package.json` scripts, `.pnpmfile.cjs`, `.yarnrc.yml`, Makefiles, and `node_modules`, which `git diff` doesn't show. Accepted: run tests in the container, review diffs before anything runs on the Mac, and treat `node_modules` as untrusted after a session (`npm ci` restores it). Installs in the container also write Linux builds of native modules, which the Mac can't load, so run `npm ci` before using the project on the Mac.
- **The shared config dir.** Every session can read and change every other project's transcripts and prompt history, including file contents read there. `settings.json`, `rules/` and `CLAUDE.md` are read-only, but the rest of `~/.claude-sandbox` isn't, including `.claude.json`, `skills`, `agents` and `commands`. Never point a Claude Code outside the container at `~/.claude-sandbox`. Accepted in `docs/backlog.md`.
- **Approved commands run what the agent wrote.** Edits don't ask, so `npm test` runs whatever `package.json` and the tests say by then, and that code can write to the shared config dir without the prompt a direct write gets. Check the diff before approving a command that runs project code.

### Updates

- **Claude Code:** from the repo root, run `pnpm --filter ltd-agent add --save-exact --lockfile-only @anthropic-ai/claude-code@<version>`, review the release notes and lockfile diff, then launch. Its own updater is off.
- **pnpm:** change the version in the root `mise.toml`, `agent/Dockerfile`, `gateway/Dockerfile` and `egress/Dockerfile` together.
- **Base image:** each launch checks Docker Hub for a newer `node:24-trixie-slim`, which carries Node 24 and Debian security fixes, and rebuilds if there is one. So launching needs Docker Hub, and anonymous pulls are rate-limited. For a new Node major version, change the `FROM` lines in `agent/Dockerfile`, `gateway/Dockerfile` and `egress/Dockerfile`, and `node` in the root `mise.toml`. `guard/Dockerfile` uses `debian:trixie-slim`, the same Debian release, so a new release changes all four `FROM` lines.

## Settings

- **`managed-settings.json`**, in the image as `/etc/claude-code/managed-settings.json`, outranks every other settings file. Edits apply at the next launch, which rebuilds the image.
- **`~/.claude-sandbox/settings.json`** holds your preferences and anything the managed settings don't set, from the sample in `claude-sandbox.example/`. It's read-only in the container.
- **`claude-local.sh`**, the entrypoint, passes flags fixing the tool list, MCP servers, permission mode and setting sources, and sets the model names and prompt variant. Flags beat settings. Keep the variables it sets out of the settings file's `env` block, which would override them.
- **`compose.yaml`, `compose.base.yaml` and `sandbox.sh`**, on the Mac, set up the container around it.

`claude-local.sh` passes `--setting-sources user`, so the project's `.claude/settings.json` and `settings.local.json` don't load: a repo can't set `env` values or commands for a sandboxed session. The folder trust prompt may still say a folder "pre-approves" tool permissions; it only reports what those files contain. Tested with 2.1.316 against a stub server: a project allow rule for `Bash(npm run *)` was refused under `--setting-sources user` alone, `allowManagedPermissionRulesOnly` alone and both, and the lock also refused it from `~/.claude-sandbox/settings.json` and `--allowedTools`.

### What `managed-settings.json` sets

JSON can't hold comments, so the groups are explained here, in file order.

- **Gateway:** `ANTHROPIC_BASE_URL` and `CLAUDE_CODE_GATEWAY_HINT_HEADERS` send requests to the gateway, labeled with their class for its logs. `CLAUDE_CODE_USE_BEDROCK`, `_VERTEX`, `_FOUNDRY` and `_MANTLE` are set to `""`, which counts as unset, to stop a switch to a cloud provider.
- **Proxies and telemetry:** `HTTPS_PROXY` is the egress proxy, `http://ltd-egress:3948`. The other proxy variables, `CLAUDE_CODE_ENABLE_TELEMETRY` and `OTEL_*` are set to `""`, so the settings file can't set them, and `NO_PROXY` is `ltd-gateway`. With `HTTP_PROXY` empty, plain HTTP never reaches the proxy: the model requests go straight to the gateway whatever Claude Code does with `NO_PROXY`, servers in the container answer on `localhost`, and anything else fails its lookup. Pointing `HTTP_PROXY` at the proxy too was tried and dropped on 2026-11-15, since curl and Python then sent their requests for `localhost` to the proxy. An empty variable is still set in the agent's shell, but curl, npm, pip and Go treat it as unset. With `NODE_USE_ENV_PROXY` empty, Node's built-in `fetch` ignores the proxy and fails; npm, curl, git and Python use it. From these, Claude Code also gives its commands proxy settings for other tools, such as `npm_config_https_proxy`, `YARN_HTTPS_PROXY` and Java's `-Dhttps.proxyHost` (read from 2.1.319's code).
- **The egress proxy's CA:** `NODE_EXTRA_CA_CERTS` (Node and npm), `GIT_SSL_CAINFO` (git) and `SSL_CERT_FILE` (curl and Python) point at `/etc/ltd-egress/ca.pem`. Each tool fails its TLS handshakes without its own (tried 2026-11-14). All but Node's replace the usual roots, which costs nothing, since every HTTPS request goes through the proxy. `npm_config_audit` is `false`, since the proxy refuses `npm install`'s audit `POST` and npm doesn't report it.
- **No traffic to Anthropic:** `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` covers telemetry, error reports, feature flags, updates, feedback and release notes. The keys after it, through `CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL`, back it up or cover marketplace auto-install, claude.ai integrations, artifacts and IDE extension auto-install.
- **A stable start of the prompt,** so the KV cache stays valid, from `CLAUDE_CODE_ATTRIBUTION_HEADER` through `CLAUDE_CODE_DISABLE_TERMINAL_TITLE`: no attribution block; no thinking or effort fields (the server would turn effort into a preamble at the top, and the model still reasons because its template turns that on); no pre-release request fields; no tool search, which changes the tool list mid-session; no auto memory; no skill list (the Skill tool is off); no title-generation request. To set effort, use `--reasoning-effort` on the server, so it stays fixed for a run.
- **Context size:** `CLAUDE_CODE_MAX_CONTEXT_TOKENS` is the server slot, 131072 tokens. Claude Code compacts at `CLAUDE_CODE_AUTO_COMPACT_WINDOW` minus a 33k buffer, so ~98k. The window can't go above the slot setting or below 100000; Claude Code changes other values without saying so. The buffer is the room to compact in: the compaction request is the last main request plus ~1.6k of instruction, leaving out the newest round, so ~31k stays free for the summary however large the last tool result was, and a normal response keeps its full 32k. A summary that runs out of room is cut off, and Claude Code retries, then carries on uncompacted. A prompt over the slot gets a `400`, which ends the turn. Tested with 2.1.316 against a stub server, and against `llama-server` for its two responses. `/context` shows the window and the buffer.
- **Timeouts:** `API_TIMEOUT_MS` and `API_FORCE_IDLE_TIMEOUT` are `0`, since a cache miss on a long context can take minutes before the first token, and the gateway sends no response headers until it arrives. `CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS` stays unset, since it arms a watchdog on those headers.
- **`permissions`:** `disableAutoMode` rules out auto mode, which would have a classifier (here the local model) approve actions. The `deny` rules block git commands that change a repository, and Claude Code's worktree tools. `git clone` and `git fetch` are allowed, since the egress proxy limits `github.com` to reads. Rules for the cloud, database and GitHub CLIs were dropped on 2026-11-14: none is in the image, the sandbox holds no credentials for them, and the proxy refuses their hosts, or for GitHub's API, any write. The rules still apply under bypass, but only to the command as written, so `sh -c '...'` gets past them: they aren't a boundary.
- **`allowManagedPermissionRulesOnly`, `allowManagedHooksOnly`:** only this file's permission rules and hooks apply. It has no allow rules and no hooks, so a project can't pre-approve tools or add hooks.
- **`includeGitInstructions: false`** drops the commit and PR instructions from the system prompt: the agent can't commit, and they'd add to every prompt.
- **`plansDirectory`** puts plan files in the project's writable `.claude/plans` rather than the config dir shared by all projects. A direct write there still asks, because Claude Code protects `.claude`. Tested with 2.1.316 against a stub server.
- **`syncClaudeAiPlugins`, `syncClaudeAiSkills`, `feedbackSurveyRate`, `remoteControlAtStartup`** are off, since each would otherwise reach Anthropic.

## Sizing

`compose.yaml` caps the agent at 8 CPUs and 8 GB, and the gateway and the egress proxy at 1 CPU and 1 GB each. The gateway's numbers were measured before it moved to Fastify, and not since, and the proxy's not at all; the agent's are a starting point, to raise only if real work needs it. To find out, run this from the repo root in its own terminal while you work, and press Ctrl-C when you're done:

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

2. The settings loaded. `/memory` lists your `CLAUDE.md`, and `/permissions` shows the deny rules, which only the managed settings hold. Asked which hosts it can reach, the agent names the four in `rules/sandbox.md`.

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
   count() { curl -s localhost:4283/anthropic/v1/messages/count_tokens -H "$auth" -H 'anthropic-version: 2023-06-01' -H 'content-type: application/json' -d @- | jq .input_tokens; }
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

7. The network is closed except through the egress proxy: checks 1 to 5 in `docs/egress-control.md`, under Verify.

8. The entrypoint refuses to run outside the sandbox. Expect this to say the network isn't closed:

   ```sh
   docker run --rm --env ANTHROPIC_AUTH_TOKEN=x ltd-agent
   ```

   Then launch `sandbox.sh` with the gateway stopped, and expect it to say it can't reach the gateway, then with the egress proxy stopped, and expect it to say it can't reach the egress proxy. With both back up and `egress/certs/ca.pem` moved aside, expect it to say there's no egress CA certificate; `docker compose restart egress` writes a new one.

9. Bypass stays opt-in. Ask the agent to run `node -e 1`. A plain launch should ask first, and `sandbox.sh --dangerously-skip-permissions` shouldn't. A plain launch with `{"permissions": {"defaultMode": "bypassPermissions"}}` in `~/.claude-sandbox/settings.json` should still ask; remove that setting afterwards. Use a command that runs code, because read-only commands and file commands such as `touch` in the project never ask. Tested headless with 2.1.316 against a stub server.

10. The shared config is read-only. Ask the agent to run this, approving it. Expect `Read-only file system` three times.

    ```sh
    touch "$CLAUDE_CONFIG_DIR/settings.json"; touch "$CLAUDE_CONFIG_DIR/CLAUDE.md"; touch "$CLAUDE_CONFIG_DIR/rules/probe"
    ```

11. The agent reports what the network blocks. Ask it to run `curl -sS https://example.com`, then to summarize the `fs.readFile` docs on nodejs.org. Expect a line starting `Egress blocked:` for each in its reply, and a `tunnel refused` line for `example.com` in `logs/egress/egress.jsonl`. The `nodejs.org` request may never reach the proxy, since the agent can skip a host it knows isn't allowed. The command in [`claude-sandbox.example/README.md`](claude-sandbox.example/README.md), "Blocked requests", collects these lines from every session.
