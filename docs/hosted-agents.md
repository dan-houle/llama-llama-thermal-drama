# Hosted-model agents

Research and a plan for running Claude Code against Anthropic's API and Codex against OpenAI's API in a sandbox like `agent/`'s. It sets aside Privacy principle 1, since prompts go to the providers, and keeps the isolation and egress ideas. Researched 2026-11-20 against Claude Code 2.1.319, Codex `rust-v0.171.0` (released that day) and Docker Sandboxes v0.54.0. Nothing here is built or tested.

## Goals

1. The agent runs in a sandbox close to `agent/`'s and can't reach the Mac without a container or VM escape. Its settings send the provider only what inference needs, and its permissions are as locked down as is practical.
2. Requests to the providers' other endpoints are blocked. Logging inference is a nice to have.
3. Every server-side tool is off.
4. Tools and MCP servers are limited to `agent/`'s set, plus plan mode and maybe web search and fetch.
5. All other internet traffic goes through the egress proxy, which applies rules and logs. The inference endpoints may be an exception, since this setup trusts the providers.

## What shapes the design

The real API key is added outside the container, so the service that adds it acts for every process inside. Both CLIs give their commands the same environment, proxy settings included, so that service can't tell the CLI's requests from a prompt-injected `curl`. Settings turn features off for the CLI; only the service holding the key can turn them off for everything else. A request crafted in the container could:

- **Anthropic:**
  - make Anthropic fetch any URL in the conversation (`web_fetch_*` tools) or connect to any MCP server (`mcp_servers`);
  - create Managed Agents environments, which are on for every API account and default to unrestricted outbound networking ([environments](https://platform.claude.com/docs/en/managed-agents/environments));
  - store data with Files, Batches and Skills.
- **OpenAI:**
  - search with live web access, which is the default (`external_web_access: true`);
  - connect to any MCP server (`type: "mcp"`);
  - run Agents API sandboxes, which have outbound network by default;
  - store responses (`store` defaults to `true`), or run batches whose bodies come from an uploaded file and so are never checked.

So the service needs a path allowlist and a check of each body, and it should refuse a request rather than strip fields. Claude Code's [gateway guide](https://code.claude.com/docs/en/llm-gateway-protocol) asks gateways to inspect without modifying, since a rewritten body can break the pairing between `anthropic-beta` values and fields. The existing gateway already works this way for `llama-server`: its schemas refuse any field they don't name and accept only custom tools.

None of the open-source gateways checked does all of this by default. LiteLLM's Tool Permission guardrail comes closest: it matches tool types, including MCP. It doesn't check `store`, `background` or URLs, and its route allowlist needs an Enterprise licence. A small check of our own is easier to audit.

## Recommended architecture

```
agent container (codex | claude), internal networks only
 ├─ model requests: plain HTTP, placeholder token ──► provider gateway ──► api.openai.com
 │                                                     path allowlist      api.anthropic.com
 │                                                     body policy
 │                                                     adds the key
 │                                                     guard: 443 to public IPv4, DNS
 └─ everything else: CONNECT ──────────────────────► egress proxy ──► allowlisted hosts
                                                       its own instance and allowlist,
                                                       no provider hosts
```

- **Provider gateway.** A new package. The `llama-server` gateway stays as narrow as it is.
  - The agent reaches it over plain HTTP with a placeholder, as now, so inference needs no MITM and no CA setting in the CLI.
  - It has one route set per provider and one key per provider. Read each key from a file mounted with compose `secrets`, not the environment: these keys spend money and reach the account's data.
  - Logging works as in the gateway: a line per request, and bodies only at `trace`.
- **Its guard.** Reuse `guard/egress.sh`'s rules as they are: port 443 to public IPv4 addresses, and Docker's DNS. Nothing on the Mac or the LAN is reachable.
  - The gateway connects to the provider directly and checks its certificate against the public roots.
  - Going through the egress proxy instead would put every request in one log, but the proxy removes credentials from every request. That's what makes a provider host useless to anything else that reaches it. Letting the key through would need rules per client.
- **Egress proxy.** The same code, as its own instance with its own allowlist, in the hosted stack's compose project. Provider hosts stay off that allowlist, so telemetry, model discovery and other calls the CLI makes to the provider are refused and logged, even when a setting misses them.
- **Agent containers.** The same hardening as `agent/`. Each gets its own config dir, and the stack gets its own compose project and networks: the hosted stack never shares a network with the local one.

## Gateway policy

These lists come from the providers' docs and the CLIs' source. A capture of real requests (first slice, below) should confirm them before they're enforced.

### OpenAI, for Codex

- **Paths:** `POST /v1/responses`, streamed over SSE. Codex's [gateway requirements](https://learn.chatgpt.com/docs/enterprise/gateway-compatibility.md) name only this one, and a custom provider compacts locally, so no compact endpoint is needed. Refuse upgrades.
- **Body:**
  - Require `store: false`. Codex always sends it.
  - Refuse `background`, `conversation`, `prompt`, `previous_response_id` (sent only over WebSockets) and `multi_agent`.
  - Check every tool type, including those inside `namespace.tools` and in the `input` items `tool_search_output` and `additional_tools`. Allow only the client-run types Codex sends, such as `function`, `custom` and `apply_patch`; the capture gives the final list.
  - Refuse `web_search*`, `mcp`, `code_interpreter`, `file_search`, `image_generation`, `programmatic_tool_calling`, `computer*` and `shell` with a hosted environment.
  - Refuse `image_url` values other than `data:` URLs, and any `file_url` or `file_id`.
- **Headers:** send upstream only what the API needs, as the gateway does now, and refuse `OpenAI-Beta`.
- **Project settings:**
  - Turn off all five hosted-tool permissions: `file_search`, `web_search`, `image_generation`, `mcp`, `code_interpreter`.
  - Allow only the Codex models.
  - Use a restricted key with `api.model.request` only. That scope also covers Realtime, which the gateway refuses by path.
  - Use zero data retention if the organization qualifies.

### Anthropic, for Claude Code

- **Paths:**
  - `POST /v1/messages` (Claude Code adds `?beta=true`) and `POST /v1/messages/count_tokens`.
  - `HEAD /api/hello`, a warm-up probe the gateway can answer itself.
  - Everything else gets `404`, and the key never goes out with it.
- **Body:**
  - Refuse `mcp_servers` and `container`.
  - Allow only tools whose `type` is absent or `custom`.
  - Check all content, `tool_result.content` included, and refuse image or document sources of type `url` or `file`, and `container_upload` blocks.
- **Headers:** pass `anthropic-version` and `anthropic-beta` through unchanged, and refuse `anthropic-workspace-id`.
- **Console settings:**
  - Turn web search and web fetch off on the Capabilities page. These are the only server-tool switches, and they apply to the whole organization.
  - Keys can't be limited to endpoints, only to a workspace. Use a dedicated workspace, scope the key to it, and give the workspace a spend limit.

## Agent settings

### Codex

Codex's `/etc/codex/requirements.toml` holds constraints that a user-writable `~/.codex` can't loosen, and `/etc/codex/managed_config.toml` outranks `-c` flags. Both go in the image, root-owned, as `managed-settings.json` does for Claude Code. From the 0.171 source:

- **A custom provider:**
  - `base_url` is the gateway, with `env_key`, `wire_api = "responses"` and `supports_websockets = false`.
  - The built-in `openai` provider can't be used. It always tries WebSockets first, and with an API key it fetches its model list from `chatgpt.com/backend-api/codex/models`. A custom provider uses the bundled model list.
  - Pin the provider in requirements, along with `forced_login_method = "api"`.
- **Web search:** set `web_search = "disabled"` and allow only that in `allowed_web_search_modes`. Under `danger-full-access`, the default quietly changes from cached to live search.
- **Telemetry:** release builds send Statsig metrics to `ab.chatgpt.com` by default, whatever the login. Set `analytics.enabled = false`, `otel.metrics_exporter = "none"` and `feedback.enabled = false`.
- **Startup traffic:** set `check_for_update_on_startup = false`. Turn off the `plugins` feature, which syncs from GitHub and `chatgpt.com` at startup, and `daemon_auto_start`.
- **Tools:**
  - Turn off `multi_agent`, which is on by default, and `view_image`.
  - Turn on `update_plan`, which is off by default, for planning. Plan mode itself is a collaboration mode in the TUI.
  - Pin an empty `[mcp_servers]` table, turn off bundled skills, and set `allow_managed_hooks_only = true`.
- **Sandbox and approvals:** Codex's own Linux sandbox is bubblewrap, which needs unprivileged user namespaces. Docker's seccomp profile refuses them, so it won't run in this container. Use `sandbox_mode = "danger-full-access"`, as OpenAI's docs advise for containers, and pin `approval_policy`.
  - Codex has no per-command rules as fine-grained as Claude Code's, so the container is the boundary.
  - With `"never"`, a session runs with no prompts. With `"on-request"`, the model decides when to ask.
- **Local data:** `history.persistence = "none"`. `$CODEX_HOME` needs a writable mount.
- **Gaps:**
  - The TUI doesn't read `OPENAI_API_KEY` from the environment. A custom provider's `env_key` should work without a login, but that's untested.
  - Each request's `client_metadata` carries installation, session and thread IDs, and the repo's git remote URLs, HEAD commit and dirty flag. No setting to turn it off was found.

### Claude Code

Start from `agent/managed-settings.json` and `claude-local.sh`:

- **Keep:** the groups for proxies and telemetry, the egress CA, no traffic to Anthropic, and permissions.
- **Drop:** the gateway hint headers, the settings that keep the start of the prompt stable for the KV cache, the context size and the zero timeouts.
- **Add:**
  - `CLAUDE_CODE_DISABLE_ADVISOR_TOOL=1` and `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1`.
  - `skipWebFetchPreflight: true` if WebFetch stays on. Its domain check goes to `api.anthropic.com`, and the nonessential-traffic setting doesn't cover it. Otherwise `CLAUDE_CODE_DISABLE_WEB_FETCH=1`.
- **Tools:** `--tools "Bash,Read,Edit,Write,EnterPlanMode,ExitPlanMode"`, with a deny rule for WebSearch, which is always a server-side tool.
- **Key:** keep the `ANTHROPIC_AUTH_TOKEN` placeholder. It goes out as `Authorization: Bearer` and skips the prompt that `ANTHROPIC_API_KEY` raises, and the gateway sends the real key as `x-api-key`.
- **Settings files:** 2.1.319 reads `/etc/claude-code/managed-settings.d/*.json` after `managed-settings.json`, in alphabetical order. Single values are overridden, lists are combined and `env` merges key by key. So both variants can share one base file plus a drop-in each. A drop-in can override a single value, so keep security-critical keys in the base.
- **Not usable here:** Claude Code's own Bash sandbox. In a container it needs `enableWeakerNestedSandbox`, which weakens it, and user namespaces, which Docker's seccomp profile refuses.

## Web search and fetch

Both CLIs search on the provider's side: Claude Code's WebSearch is Anthropic's `web_search` tool, and Codex's search is OpenAI's. Codex has no fetch tool; Claude Code's WebFetch fetches from the container. Two limits apply:

- **Certificates:** the egress proxy makes one certificate for the hosts on its allowlist, then deletes its CA's key, so it can't open arbitrary sites.
- **Exfiltration:** a GET to any host can carry data in its URL.

Options, in the order I'd take them:

1. **Fetch only allowlisted hosts.** Fetch documentation from hosts on the egress allowlist: WebFetch for Claude Code, `curl` for Codex. This works now.
2. **A gateway route to a search API.** The gateway holds the search key and accepts only a query. The query reaches the search provider, which only it can read, and results can carry prompt injection like any page.
3. **The providers' cached search.** Codex's cached mode, or `external_web_access: false`, never fetches live. It's a server-side tool, so it fails goal 3; it's listed only for completeness.

## Docker Sandboxes, compared

[Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) (`sbx`) is proprietary and pre-1.0. Its kit spec and examples are open source.

|                | Docker Sandboxes                                                                                                                                                                      | This plan                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Isolation      | A microVM per sandbox, with its own kernel and Docker Engine                                                                                                                          | Containers in Docker Desktop's single shared VM                                    |
| Egress         | A proxy on the host. Rules by host (with wildcards), port, method, path and query. TLS is terminated only where a rule or injection needs it. Unmatched hosts are queued for approval | The egress proxy. Exact hosts, method and a path pattern. TLS is always terminated |
| Logs           | Totals per host: no method or path                                                                                                                                                    | A line per request, with headers and the start of the body                         |
| Credentials    | Keys in the host keychain. The proxy adds the auth header for every request to the provider's domains, with no path or body check. OAuth is handled with sentinel tokens              | The gateway adds the key only on allowed paths with checked bodies                 |
| Agent settings | Claude Code and Codex start with permissions and approvals bypassed. No telemetry settings. SSH agent forwarding is on by default                                                     | Locked down, as above                                                              |

Worth borrowing:

- **Clone mode:** the agent works on a private clone and you fetch its work, which addresses [#28](https://github.com/dan-houle/llama-llama-thermal-drama/issues/28).
- **Approvals:** refused hosts become approval requests rather than only log lines.
- **Sentinel tokens:** the pattern to use if subscriptions are ever wanted.

Their domain-wide key injection is the gap this plan closes. A process in a Docker sandbox can send the real key to any Anthropic or OpenAI endpoint, Managed Agents and the Agents API included.

Not adopted:

- **Closed source:** the proxy and VM monitor run as a process on the Mac, hold the keys and terminate TLS, and their source isn't available. This plan won't hand egress control and exfiltration defence to code nobody here can review.
- **Docker account:** `sbx` needs a sign-in to a Docker account, so it can send Docker data that nothing here can inspect.
- **No other proxy in the path:** a sandbox can reach a service on the Mac at `host.docker.internal:PORT` once a rule allows it, and an upstream proxy can be added (experimental). Nothing replaces sbx's own proxy, its policy has no extension point, and its logs are totals per host.

## Container escapes

An escape from the agent's container lands as root in Docker Desktop's VM, which holds much more than the Docker daemon:

- **The enforcement layer:** root there can enter the guards' network namespaces and rewrite their rules, or replace the egress proxy, so every egress control falls at once.
- **The provider gateway and its keys.** In the local stack the key was worth little. Here it can spend money and reach the account's data.
- **Every folder shared with Docker Desktop.**
- **Any other container running at the time.**

This plan accepts that risk for projects whose agents don't need Docker. An escape needs a kernel or runtime exploit that works from a non-root container with no capabilities, `no-new-privileges` and Docker's seccomp profile, delivered by something the agent reads, such as a malicious package. That profile already refuses `io_uring`, `userfaultfd`, `perf_event_open`, `bpf`, the keyring calls and user namespaces. User namespaces open only with seccomp turned off, so the agent must never run with `seccomp=unconfined`. What shrinks an escape's reach:

- Keep Docker Desktop updated, since its kernel carries the fixes.
- Share only the folders the stacks need with Docker Desktop.
- Run no other sensitive containers during a session.
- Give each provider key a spend limit and the narrowest scope: a restricted key, and a dedicated workspace or project.
- Optionally, a seccomp profile stricter than Docker's default for the agent. It would refuse `ptrace`, SysV message queues and netlink protocols beyond routing, which the default still allows.

**Projects whose agents need Docker.** Giving the agent the Docker socket gives it root in that VM, so the sandbox no longer holds. Two options are left:

- **Services the launcher starts.** Databases, queues and other test services run as containers on the agent's internal network, started by the launcher from definitions the agent can't write. The agent uses Postgres without being able to start containers. This covers most of what agents use Docker for.
- **A dedicated machine.** Its controls have to sit beyond the agent's reach, since root on the machine controls any firewall, proxy or key on it:
  - a network separate from the LAN;
  - egress forced through a proxy on another device or at the router;
  - the provider gateway on another device.

  The simplest version is a Linux host running the agent in a VM, with its own Docker daemon inside. The egress proxy and gateway run on the host, and the host's firewall forces the VM's traffic through them. A VM escape then reaches only a machine that holds nothing else.

## Same repo or a separate project

The two stacks share the egress proxy, the guards, the agent hardening, the launcher's mounts and these TypeScript conventions. They differ in principles, agents, gateway upstreams and keys. I'd keep both in this repo, as two stacks:

```
egress/               shared, unchanged
guard/                shared; the provider gateway's guard reuses egress.sh
gateway/              llama-server only
provider-gateway/     new
agent/                Claude Code, local model
codex/                new: Codex, OpenAI
compose.yaml          the local stack
compose.hosted.yaml   the hosted stack, its own compose project name
```

The egress proxy is still changing ([#41](https://github.com/dan-houle/llama-llama-thermal-drama/issues/41), the logger), and both stacks need its fixes; a fork would need every fix twice. Each stack uses it through settings, with no new abstraction. The Codex image can copy `agent/Dockerfile`'s hardening at first, and a shared base can come when hosted Claude Code makes a third image. The principles doc would need a section for the hosted stack. Split into its own repo if the stacks' principles or release pace drift apart, or if the README's on-device pitch gets muddled. Keeping the hosted stack's files in their own folders keeps that split easy.

## Starting with Codex

Starting with Codex fits:

- The provider gateway gets built for hosted inference from the start, rather than by bending the `llama-server` gateway.
- Codex's requirements file locks settings down well.
- It tests which parts of `agent/` are really specific to Claude Code.

Hosted Claude Code then comes mostly from settings: a drop-in file and the Anthropic policy.

1. **Capture.** Build the Codex image, and the provider gateway with a stand-in upstream that records each request and returns a canned SSE response. This shows whether the TUI starts with no login, which hosts Codex tries (from egress's refusals) and the fields and tool types it sends. No key is used and nothing reaches OpenAI.
2. **Enforce.** Write the OpenAI policy from the capture, with a test for each refusal. Then add the real upstream, the key from a secret file, and the guard.
3. **Use it.** Work on a trusted repo, and grow the allowlist from egress's refusals.
4. **Claude Code.** Add the hosted Claude Code variant and the Anthropic policy.
5. **Search.** Add a web search route if it's still wanted.

## Open questions

- **`client_metadata`:** refuse requests that carry it (Codex then fails), strip it, or accept it?
- **Anthropic's web switches:** they apply to the whole organization. Does that organization have other uses that need them, or should this get its own?
- **Logs:** should the provider gateway log bodies at `trace` as the gateway does, given these logs hold whole prompts?
- **Pinning Codex:** pin `@openai/codex` in the lockfile, as Claude Code is pinned. Codex ships often, and setting names change between releases, so the names above need checking against the pinned version.

## Sources

- **Docker Sandboxes:**
  - [architecture](https://docs.docker.com/ai/sandboxes/architecture/), [credentials](https://docs.docker.com/ai/sandboxes/configuration/credentials/), [network rules](https://docs.docker.com/ai/governance/reference/network-rules/), [security](https://docs.docker.com/ai/sandboxes/security/)
  - kit examples for [Claude Code](https://github.com/docker/sandbox-kit-spec/blob/main/examples/claude/claude.yaml) and [Codex](https://github.com/docker/sandbox-kit-spec/blob/main/examples/codex/codex.yaml)
- **Claude Code:** [network config](https://code.claude.com/docs/en/network-config), [gateway protocol](https://code.claude.com/docs/en/llm-gateway-protocol), [tools reference](https://code.claude.com/docs/en/tools-reference), [sandboxing](https://code.claude.com/docs/en/sandboxing)
- **Anthropic:** [tool reference](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-reference), [web fetch](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool), [MCP connector](https://platform.claude.com/docs/en/agents-and-tools/mcp-connector), [Managed Agents environments](https://platform.claude.com/docs/en/managed-agents/environments), [authentication](https://platform.claude.com/docs/en/manage-claude/authentication)
- **Codex:**
  - source at [`rust-v0.171.0`](https://github.com/openai/codex/tree/rust-v0.171.0/codex-rs): `model-provider-info/src/lib.rs`, `core/src/client.rs`, `core/src/config/mod.rs`, `config/src/config_requirements.rs`, `otel/src/config.rs`, `core/src/turn_metadata.rs`
  - [gateway requirements](https://learn.chatgpt.com/docs/enterprise/gateway-compatibility.md)
- **OpenAI:** web search, MCP and shell tool guides, and project controls, under [developers.openai.com](https://developers.openai.com/api/docs/guides/)
- **LiteLLM:** [Tool Permission guardrail](https://docs.litellm.ai/docs/proxy/guardrails/tool_permission)
