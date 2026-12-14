# Codex within an enterprise configuration

What building a Codex sandbox in this repo (`codex/`, `compose.openai.yaml`) taught us, as the starting point for a separate project. That project's goal: run Codex as safely as possible within what the enterprise configuration allows, in two variants, one native on macOS or Windows and one in a container.

Everything here was read from Codex 0.171.0's source or observed with it in November 2026. "Tested" marks what was run; the rest is from the source.

## Context

- The team may use OpenAI or local models, not Anthropic.
- Codex is an approved, managed tool for organization projects. Prompts and code going to OpenAI is the intended use, so the threats are prompt injection and agent mistakes, not the provider.
- Sign-in is a ChatGPT Enterprise workspace account. A ChatGPT workspace and an OpenAI API platform organization are separate memberships, and this account can't create API keys. So a key-based setup, including a gateway that holds the key, is out.
- The workspace disables device-code sign-in.
- The workspace pushes Codex requirements of its own, which win over local ones.

## What the enterprise configuration enforces

Codex downloads "enterprise-managed requirements" from the ChatGPT backend for plans that call for managed config, and layers them above the system's `requirements.toml`. Where both set a key, the enterprise value applies; feature pins from every source combine. `/debug-config` in a session lists each requirement with its source. Tested, signed in:

| Requirement                 | Enterprise value                                                           |
| --------------------------- | -------------------------------------------------------------------------- |
| `allowed_sandbox_modes`     | `read-only`, `workspace-write`                                             |
| `allowed_approval_policies` | `on-request`, `untrusted`                                                  |
| `allowed_web_search_modes`  | `live`, `cached`, `disabled`                                               |
| `allow_managed_hooks_only`  | `false`                                                                    |
| `enforce_residency`         | `us`                                                                       |
| `features`                  | several off, among them `chronicle` and `ultrafast_mode`, from role groups |

So:

- Codex's own sandbox must be on, and every command runs in it. `danger-full-access` isn't allowed.
- Approvals can't be turned off: `never` isn't allowed.
- Live web search is allowed, and a local requirement can't take it away. A default can start sessions with it off, but a trusted repo's `.codex/config.toml` could turn it on.
- Local requirements still count where the enterprise sets nothing, such as feature pins. `/debug-config` didn't list the local provider, login, MCP or telemetry requirements, so whether those still apply under the enterprise layer is an open question.

## Codex 0.171 facts that shape a design

### Settings

- **Requirements,** which no config or flag can change, come from `/etc/codex/requirements.toml` on Unix or `%ProgramData%\OpenAI\Codex\requirements.toml` on Windows, then the enterprise's, then the legacy `/etc/codex/managed_config.toml`, then macOS managed preferences. Codex ignores a requirements key it doesn't know.
- **Config layers,** lowest first: packaged defaults, `/etc/codex/config.toml`, `$CODEX_HOME/config.toml`, a selected profile, the project's `.codex/config.toml` files from the repo root down to the working folder, then flags. `--strict-config` refuses unknown keys in config files; `codex login`, `features` and `debug` reject the flag.
- **Requirements can pin** login methods and ChatGPT workspaces (`allowed_chatgpt_workspaces`), the model provider and its whole definition, `chatgpt_base_url`, approvals, sandbox modes, web search modes, update checks, feedback, OpenTelemetry exporters, MCP servers (an empty `[mcp_servers]` table turns them all off), hooks, features, deny-read paths and a managed network proxy.
- **Requirements can't pin** `analytics.enabled`, `notify`, `openai_base_url` or subagents (`agents.enabled`).

### Project trust

- **Trusted:** Codex loads the project's `AGENTS.md` files and its `.codex` config, hooks and exec policies, within requirements.
- **Untrusted:** it loads none of those, `AGENTS.md` included.
- **No decision:** the TUI asks at start. A decision is `[projects.'<path>'] trust_level` in a user-level config.
- A trusted repo's config can set anything requirements don't hold: an approval policy within the allowed list, a `notify` command that runs after each turn, exec policies that skip approvals, or live web search.

### Where requests go

- With a ChatGPT login, the built-in provider sends inference to `https://chatgpt.com/backend-api/codex`, but any config layer's `openai_base_url` moves it, and the login with it.
- A provider defined in requirements, with `requires_openai_auth = true`, `name = "OpenAI"` and a fixed `base_url`, works with a ChatGPT login. Tested, without the enterprise layer: a trusted repo's config that set `openai_base_url` and `chatgpt_base_url` elsewhere didn't move requests.
- The name "OpenAI" makes Codex treat a provider as the built-in one, which makes image generation and web search available; feature and web search requirements turn them off.

### Sign-in

- The login is `$CODEX_HOME/auth.json`: an access token and a long-lived refresh token. It's a file when there's no keyring, and a container has none; Docker's seccomp profile also refuses the keyring calls.
- Codex follows a symlinked `auth.json`. It writes replacements (a temp file, then a rename) and its lock, `auth.json.lock`, beside the target, so the login can live in a folder of its own. Tested.
- `codex login` signs out first, which deletes `$CODEX_HOME/auth.json`, link and all. Tested: run in a container with a linked login, it saved nothing. Sign in from the TUI instead. `/logout` likewise deletes only the link.
- With device code disabled, sign-in is the browser flow, whose callback goes to `127.0.0.1:1455` on the machine running Codex. Tested in a container: open the link on the host, then pass the callback address the browser fails to load into the container, with `docker exec <container> curl -s '<address>'`.
- A session that can write the login's folder can swap in another account's login, which later sessions would use. `allowed_chatgpt_workspaces` makes Codex refuse other workspaces.

### Codex's own sandbox

- It wraps the commands Codex runs. Codex itself, and its login, run outside it.
- **Linux:** bubblewrap, which needs unprivileged user namespaces. Docker's default seccomp profile refuses them, so in a default container every sandboxed command fails with `bwrap: No permissions to create a new namespace…` and Codex asks to rerun it outside the sandbox. Tested.
- **Landlock,** the older Linux sandbox (`features.use_legacy_landlock`), refuses filesystem-restricted runs: "filesystem-restricted execution requires bubblewrap to isolate app-server sockets". Tested.
- **With user namespaces allowed,** bubblewrap works in Docker Desktop's VM. Tested in a throwaway container with seccomp off and otherwise hardened (no capabilities, `no-new-privileges`, read-only root): in `workspace-write`, commands wrote the working folder but not the home folder, and had no network until `sandbox_workspace_write.network_access = true`.
- **macOS** uses Seatbelt, and Windows has its own sandbox options. Neither was tested here, including what Seatbelt lets commands read.
- **A managed network proxy,** with per-domain allowlists and header injection, can be set through `network_proxy` requirements and is enforced through the sandbox. The enterprise doesn't set one.

### Defaults worth knowing

- About 70 features are on by default, among them subagents, ChatGPT apps and connectors, plugins, image generation, browser and computer use, the background daemon, hooks and model discovery with an API key. `codex features list` shows each one's state.
- **Subagents** are on unless `agents.enabled = false`; the `multi_agent` feature pin alone doesn't turn them off.
- **Telemetry:** metrics go to `ab.chatgpt.com` unless `otel.metrics_exporter = "none"`; feedback uploads go to Sentry unless `feedback.enabled = false`; `analytics.enabled` is a config setting only.
- **Code mode:** the model gets an `exec` tool that runs JavaScript in a V8 isolate and calls the other tools, such as `exec_command`, from it. `codex debug prompt-input <text>` shows the tools and instructions the model gets.
- **Environment:** commands don't inherit variables whose names contain `KEY`, `SECRET` or `TOKEN`, but other processes running as the same user can read them, for example from `/proc/1/environ`. Tested.

### Distribution and updates

- `@openai/codex` on npm has no install scripts. Each platform's binary is an optional dependency (`@openai/codex@<version>-<platform>`), all published with provenance; the Linux arm64 one unpacks to about 446 MB.
- Stable releases go to the `latest` tag every 2 to 4 days, mostly as new minor versions; `alpha` is the prerelease channel.
- Setting names change between releases and requirements ignore unknown keys, so each update needs its names checked against the source. `codex features list` and `codex debug prompt-input` are quick checks.

## The container prototype

What `codex/` and `compose.openai.yaml` in this repo do. Each part was tested, except where noted.

- **Network:** the agent shares a guard container's network namespace, whose iptables rules (`guard/egress.sh`) allow new connections only to port 443 on public IPv4 addresses, and Docker's DNS. The host, the LAN, private ranges and other ports are refused. The entrypoint refuses to start unless its default gateway, a private address, is refused.
- **Hardening:** non-root, no capabilities, `no-new-privileges`, no setuid programs, a read-only root, limits on CPU, memory and processes, and a fresh container per session.
- **Files:** the project is read-write at its host path. `.git`, `.codex`, `.agents`, `.claude`, `.vscode` and other files the host trusts are read-only. `CODEX_HOME` is scratch space cleared at exit: the user's `config.toml` and `AGENTS.md` are copied in from read-only mounts, and only the transcripts and the login's folder are mounted read-write. So a session can't leave settings, instructions, exec policies or skills for later ones.
- **Settings:** requirements pin a ChatGPT login stored as a file, the provider, web search, approvals, sandbox modes, update checks, telemetry, MCP servers and 16 features. The entrypoint marks the project trusted, so its `AGENTS.md` files load.
- **Under the enterprise layer,** its sandbox mode, approval and web search pins are overridden. Codex's sandbox is then required and can't start, so every command needs an approval to run outside it.
- **Gaps even when it works:**
  - Egress is open to any public host on port 443, so a prompt-injected session can send out the project, the transcripts and the login.
  - The login is readable inside the container.
  - Nothing outside the agent's reach logs model requests.
  - Nothing shows a call that a setting misses.

## Options for the container variant

1. **Allow user namespaces in the agent's container,** with a seccomp profile of Docker's default plus user-namespace creation, and default to `workspace-write`.
   - **Gain:** Codex's sandbox then works as the enterprise requires. Commands can't write outside the project, which also protects the login's folder and Codex's config.
   - **Cost:** anything in the container can create user namespaces, which widens the kernel surface that container escapes rely on.
   - **Network:** package installs need `network_access = true` inside the sandbox.
2. **Ask the admin for an exception** that allows `danger-full-access`, and perhaps `never`, for a containerized setup where the container is the boundary.
3. **Approve each command's retry outside the sandbox.** It stays within policy, but every command prompts.

## The native variant

- It's the setup the enterprise policy is built for: Codex's own sandbox (Seatbelt on macOS) with `workspace-write` and `on-request` approvals.
- **What it loses compared with the container:**
  - Codex and its login run as the user, unsandboxed.
  - What sandboxed commands may read is untested.
  - Network is only on or off, unless the managed network proxy is used.
- **Ideas to explore:**
  - local requirements through the platform's managed paths, for the keys the enterprise leaves open
  - `deny_read` requirements for credential and secrets folders
  - a separate OS user for agent sessions
  - the managed network proxy's domain allowlist, if the enterprise allows it

## Open questions

- Do the local requirements the enterprise doesn't set (the provider, `chatgpt_base_url`, the login method, the MCP allowlist, telemetry) still apply under its layer? Rerun the redirect test while signed in: a project `.codex/config.toml` that points `openai_base_url` and `chatgpt_base_url` elsewhere should leave requests working.
- Will the admin allow `danger-full-access` for a containerized setup, and share the workspace ID for `allowed_chatgpt_workspaces`?
- Is live web search meant to be available, and should local config default it off?
- Is a seccomp profile that allows user namespaces acceptable for the container variant?
- Where should model requests be logged? With a ChatGPT login, a gateway would have to hold and refresh OAuth tokens against an undocumented backend. Today the transcripts are the only record, and the agent can change them. Does the enterprise keep its own audit or compliance logs?
- What does the native variant need on Windows?

## What carries over from this repo

- The guard sidecar, which sets a container's iptables rules from a separate container with `NET_ADMIN`, and the hardening in `compose.base.yaml`.
- The launcher's protections: `--file` and `--env-file /dev/null` so a project can't feed compose its own files, and read-only mounts over files the host trusts.
- The egress proxy, if the container variant adds a host allowlist.
