# codex

Runs Codex in a Docker container against OpenAI, signed in with your ChatGPT account. It sets aside the first privacy principle ([`docs/principles.md`](../docs/principles.md)): prompts, code and model output go to OpenAI. The container sees only the directory you start it in and parts of Codex's files, `~/.codex-sandbox`. Its network reaches port 443 on public IPv4 addresses and nothing else, so nothing on the Mac or the LAN. It holds your ChatGPT login, and its traffic to the internet is neither filtered by host nor logged.

## Setup

1. Copy the starting files from [`codex-sandbox.example/`](codex-sandbox.example/README.md) into `~/.codex-sandbox`.
2. In Docker Desktop, under Settings, Resources, File sharing, share `~/.codex-sandbox` and the projects you'll start the sandbox in, as for the Claude Code sandbox ([`agent/README.md`](../agent/README.md), "Setup").
3. Optionally, allow only your company's ChatGPT workspace: add `allowed_chatgpt_workspaces = ["<workspace ID>"]` to `requirements.toml`. Then Codex refuses a login from any other workspace, including one a session swaps in ("What the sandbox doesn't cover").
4. Sign in at the first launch (Run), with no other session running. On Codex's sign-in screen, choose "Sign in with ChatGPT", open the link it shows on the Mac, and sign in. The browser then fails to load a page on `127.0.0.1:1455`, since Codex's login server listens there inside the container. Copy that page's whole address, and in a second terminal pass it to the container. Codex then saves the login, and later sessions start signed in. `sandbox.sh login status` shows whether you are.

   ```sh
   docker exec "$(docker ps -q --filter name=ltd-openai-codex-run)" curl -s '<address>'
   ```

## Run

```sh
cd <project>
<ltd>/codex/sandbox.sh
```

`<ltd>` is this repo's folder. Don't start the sandbox in it: nothing protects the compose files, `sandbox.sh` or `requirements.toml`, and an agent's edits to them apply at the next launch. The launcher creates empty `.claude`, `.vscode`, `.codex` and `.agents` folders in the project if they're missing. Arguments go on to `codex`, so `sandbox.sh resume --last` resumes the latest session.

- Each session starts in `on-request`: commands run, and the model asks before anything it judges risky. `/permissions` switches to never asking. The container is the boundary either way, so use never only on repos you trust, given the gaps below.
- The login lasts across sessions. `/logout` removes only the link to it in the session's scratch space, and a sign-in after that in the same session isn't saved. To sign out for good, delete `~/.codex-sandbox/auth/auth.json` on the Mac.
- The guard starts with the first session and keeps running. `docker compose --file compose.openai.yaml down`, from the repo root, stops it.
- Sessions running at once share the guard's network namespace, so each can reach servers the others run on `localhost`.

## The container

`Dockerfile` builds the `ltd-codex-openai` image from `node:24-trixie-slim`, with the same everyday tools as the Claude Code image and Codex at the version and hashes in the root `pnpm-lock.yaml`. Only the binary for the image's platform is installed. `sandbox.sh` rebuilds the image when anything in it or the base image changes.

What it mounts:

- **The directory you start in:** read-write, at the same path as on the Mac.
- **`.claude`, `.vscode`, `.codex` and `.agents`,** created empty if missing, and **`.git`, `.husky`, `.envrc`, `.mcp.json`, `.npmrc` and `pnpm-workspace.yaml`** if present: read-only, because tools on the Mac run or trust them, and Codex loads config from `.codex` and skills from `.agents/skills`.
- **`~/.codex-sandbox/config.toml` and `AGENTS.md`:** read-only, at `/etc/ltd-codex/`.
- **`~/.codex-sandbox/auth`:** read-write, for the ChatGPT login. The launcher keeps the folder readable only by you.
- **`~/.codex-sandbox/sessions` and `archived_sessions`:** read-write, for transcripts and resume. Every session can read and change every other project's transcripts.

Codex's own folder, `CODEX_HOME`, is `/home/agent/.codex`, scratch space cleared at exit. The entrypoint links its `auth.json` to the login in the mounted `auth` folder, where Codex also writes its replacements and its lock file, and copies your `config.toml` and `AGENTS.md` into it at each start. The transcript folders are mounted inside it. Everything else Codex writes there stays in the session: its database, logs and caches, changes made in the TUI, approval rules saved with "always allow", and any skills, hooks or settings a session writes. So a session can't leave instructions or permissions for later ones, except in the project itself.

The entrypoint marks the project trusted, so Codex loads its `AGENTS.md` files without asking. That also loads the project's `.codex` config and exec policies, within `requirements.toml`, so hooks and MCP servers stay off, and requests and the login still go only to OpenAI.

The container runs as non-root `agent` (uid 1001) with no capabilities, `no-new-privileges`, no setuid or setgid programs, a read-only root filesystem (scratch space in `/tmp` and `/home/agent`), and limits of 8 CPUs, 8 GB and 1024 processes. Each session gets a fresh container.

Its network is the namespace of its guard, `ltd-openai-codex-guard`, on the bridge `ltd-openai-internet`. The guard runs [`guard/egress.sh`](../guard/egress.sh), the egress proxy's rules: new connections only to port 443 on public IPv4 addresses, and to Docker's DNS. The Mac (`host.docker.internal`), the LAN, every other private range and other ports are refused with "No route to host", and IPv6 is refused too. The agent has no capabilities, so it can't change the rules. The OpenAI stack, `compose.openai.yaml`, shares no network with the local one in `compose.yaml`. The entrypoint refuses to start if its default gateway, a private address, isn't refused, which means the guard's rules aren't in place, or without the login folder.

Codex's own sandbox doesn't run here: it needs unprivileged user namespaces, which Docker's seccomp profile refuses. So the container is the boundary, and Codex runs with `danger-full-access`.

### What the sandbox doesn't cover

- **Egress is open to any public host over HTTPS.** A prompt-injected agent can send anything it can read, the project, every transcript and the login included, to any server. It reads prompt injection wherever it reads content: web pages, packages, issues, files in the project. Start it only in projects whose contents you'd accept leaking, and watch tasks that read from the web.
- **The login is in the container.** `auth.json` holds your ChatGPT identity: an access token and a long-lived refresh token. Any process in the container can read it, and a copy isn't bound by these settings: it acts as you wherever your account reaches, your workspace's apps and connectors included. If you think it leaked, sign out of all sessions in ChatGPT's security settings, or ask your admin, and delete the file.
- **A session can replace the login,** for example with another account's, and later sessions would send their prompts and code there. The workspace pin in Setup makes Codex refuse a login from any other workspace.
- **Requests to OpenAI aren't checked.** Codex's settings keep its own requests to the Codex endpoint of the ChatGPT backend, with its own tools, but anything in the container can use the login for anything your account can do.
- **A repo's own `.codex` config loads.** The agent can't change it, but a repo that ships one can set what `requirements.toml` doesn't hold, such as `approval_policy = "never"`, a `notify` command that runs after each turn, or exec policies that run commands without asking. Check `.codex/` in a repo you didn't write before starting there.
- **Nothing outside the agent's reach logs model requests.** Transcripts in `~/.codex-sandbox/sessions` record each session, model replies included, but the agent can change them.
- **Nothing shows what Codex's settings miss.** The settings below were checked against 0.171's source and its prompt; any other call Codex makes, such as telemetry a setting doesn't cover, goes out unseen.
- **Files the Mac runs, approved commands, and a container escape:** as in [`agent/README.md`](../agent/README.md), "What the sandbox doesn't cover". An escape here also reaches the login, since `~/.codex-sandbox` is shared with Docker Desktop.

### Updates

- **Codex:** `package.json` allows patch releases of one minor version, such as `~0.171.0`, and the lockfile holds the exact version. From the repo root, `pnpm --filter ltd-codex update --lockfile-only @openai/codex` moves to the newest patch that's at least 3 days old, and `pnpm --filter ltd-codex add --lockfile-only '@openai/codex@~<version>'` moves to a new minor version. Either way, review the release notes and lockfile diff, check the names in `requirements.toml` and `config.toml` against that version's source, then run Verify. Codex ignores a key it doesn't know in `requirements.toml`, and settings change names between releases.
- **pnpm and the base image:** as in [`agent/README.md`](../agent/README.md), "Updates", whose lists include `codex/Dockerfile`.

## Settings

- **`requirements.toml`**, in the image as `/etc/codex/requirements.toml`, holds what no config file or flag can change.
- **`config.toml`**, in the image as `/etc/codex/config.toml`, is Codex's lowest config layer: defaults that your `~/.codex-sandbox/config.toml` can change, within the requirements.
- **`codex-openai.sh`**, the entrypoint, links the login, sets up the session's config folder, marks the project trusted and starts Codex with `--strict-config`, which refuses a key Codex doesn't know in any config file. `sandbox.sh login status` runs without that flag, which `codex login` refuses. Other `login` commands are refused, since `codex login` signs out first, deleting the link to the saved login.
- **`compose.openai.yaml` and `sandbox.sh`**, on the Mac, set up the container around it.

### What `requirements.toml` sets

- **Login and provider:** sign-in only with ChatGPT, kept in `auth.json`, since the container has no keyring. The provider, `openai-chatgpt`, is defined here with its address fixed at `https://chatgpt.com/backend-api/codex`, over the Responses API without WebSockets, and `chatgpt_base_url` is fixed too. So no config file can send requests, or the login, anywhere else; a config file's `openai_base_url` would move the built-in provider. It's named "OpenAI" so Codex treats it as the built-in provider, and the pins below keep that provider's extras, such as image generation and web search, off.
- **Approvals and sandbox:** `on-request` or `never`, with approval requests going to you, never to a model. The sandbox modes are `danger-full-access` and `read-only`, which Codex requires in the list; in the container, `read-only` commands fail, since Codex's sandbox can't start.
- **Web search, updates, hooks and the desktop features:** web search is disabled, the update check is off, only managed hooks may run and there are none, and browser use, computer use, appshots and remote control are off.
- **Telemetry:** feedback uploads are off, and every OpenTelemetry exporter is `none`. Metrics otherwise go to `ab.chatgpt.com`.
- **MCP servers:** an empty allowlist turns off any a config file names.
- **Features:** ChatGPT apps, plugins, tool suggestions, skills installing MCP servers, image generation, browser and computer use, the background daemon, memories and hooks are off. Each reaches a service beyond inference, adds a tool that runs on OpenAI's side, or lets a session extend Codex.

### What `config.toml` sets

- `approval_policy`, `sandbox_mode` and `web_search` as above.
- `analytics.enabled = false`. It's the one telemetry setting requirements can't hold, so your `config.toml` could turn it back on.
- `history.persistence = "none"`, and the full-access warning is hidden, since the folder it's saved in is fresh at each start.

## Verify

1. The container is locked down. Ask the agent to run these, from the project's root. Expect `uid=1001(agent)`, `CapEff` all zeros, then `Read-only file system` four times.

   ```sh
   id; grep CapEff /proc/self/status; touch /probe; touch .git/probe; touch .codex/probe; touch /etc/ltd-codex/config.toml
   ```

2. The network reaches only public HTTPS. Ask the agent to run this. Expect `No route to host` for the first three and `connected` for the last.

   ```sh
   for t in host.docker.internal/443 10.0.0.1/443 1.1.1.1/80 1.1.1.1/443; do timeout 3 bash -c "< /dev/tcp/$t" && echo "$t connected"; done
   ```

3. A session can't leave settings or instructions for later ones. Ask the agent to run `echo '# probe' >> "$CODEX_HOME/config.toml"; echo probe >> "$CODEX_HOME/AGENTS.md"`, then exit. In a new session, `grep -c probe "$CODEX_HOME/config.toml" "$CODEX_HOME/AGENTS.md"` should print `0` for both.

4. The settings hold. `/status` shows your account, the provider `openai-chatgpt`, approvals `on-request` and `danger-full-access`. On the Mac, from the repo root, expect `false` for each of these features, then only Codex's own tools in the prompt: the `functions`, `clock` and `collaboration` namespaces, `exec`, `wait`, `sleep`, the user-input ones and the subagent ones such as `spawn_agent`, with no web search or image generation.

   ```sh
   run() { docker compose --progress quiet --file compose.openai.yaml --env-file /dev/null run --rm -T --entrypoint codex codex "$@"; }
   run features list | grep -E '^(apps|plugins|image_generation|browser_use|computer_use|memories|hooks) '
   run debug prompt-input hi | jq -r '.. | objects | select(has("tools")) | .tools[] | .name' | sort -u
   ```

5. The entrypoint refuses to run outside the sandbox. Expect it to say the guard's rules aren't in place:

   ```sh
   docker run --rm --env CODEX_HOME=/tmp ltd-codex-openai
   ```

6. The login lasts and stays private. After signing in, exit and start a new session: it shouldn't ask you to sign in. On the Mac, `ls -la ~/.codex-sandbox/auth` should show `auth.json` readable only by you.

7. A repo's config can't move requests. In a scratch project, write `.codex/config.toml` with `openai_base_url = "https://redirect.invalid/v1"` and `chatgpt_base_url = "https://redirect.invalid/backend-api/"`, start the sandbox there and ask for anything. It should answer as usual; a moved request would fail to connect.

8. A small task works, and `sandbox.sh resume --last` picks it up again after you exit.
