# Egress control

Plan written 2026-11-03 from the security review of the sandbox. The closed network is built (2026-11-05); the egress allowlist isn't. The egress design carries over from the `llms` repo's `docs/sandbox-plan.md` (2026-09-28), moved from apple/container VMs with socket relays to Docker networks. That plan's threat model (exfiltration after prompt injection; for each destination, ask whether an attacker can read what is sent there), its policy checks and its credential rule still apply and aren't repeated here. The "Model gate" section there is what the gateway becomes.

## Goal

The container has no route to anything except two proxies on an internal Docker network: the gateway for the model path, and an egress proxy for an allowlist of web hosts. Both log. The container never holds the llama-server key. Everything else is unreachable, including the Mac's loopback, which `host.docker.internal` used to expose in full.

The work comes in two slices, each one reviewable diff: the **closed network**, which removes every route and moves the key into the gateway, and the **egress allowlist**, which adds the one way back out to the web.

## What this closes

From the 2026-11-03 review, with the slice that closes each point.

| Open then                                                                                                                                                                                           | How it's closed                                                                                                                                                                     | Slice                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| The agent reaches the internet through `curl`, Python, npm (backlog)                                                                                                                                | The internal network has no route out; web access only through the egress proxy's allowlist, with a log record per request                                                          | the closed network removes the route, the egress allowlist adds the way out |
| `host.docker.internal` reaches every service bound to the Mac's loopback: VS Code's helpers, DBeaver, dev servers, llama-server itself                                                              | An internal network has no gateway, so the host is unreachable; the proxies are the only names that resolve                                                                         | closed network                                                              |
| The container holds the llama-server key, so the agent can call the server directly, around the gateway's log, and read the other slot's prompt through `/slots`                                    | The gateway holds the key and the container gets a placeholder; the gateway forwards only the two Messages paths and answers 404 to everything else                                 | closed network                                                              |
| An agent-writable `~/.claude-sandbox/settings.json` could route API traffic through any host (`HTTP_PROXY` family) or export prompts (`CLAUDE_CODE_ENABLE_TELEMETRY` + `OTEL_*`) on the next launch | No route exists for either; the managed env pins the keys anyway, and the egress allowlist sets the proxy keys to the egress proxy                                                  | closed network, managed settings                                            |
| A malformed request body crashed the gateway before any auth check                                                                                                                                  | Fixed 2026-11-03 (entries validated, file name bounded, writes in try/catch). Stays a requirement: once the gateway is the only route and holds the key, it is part of the boundary | done                                                                        |
| Prompt injection through fetched pages lands in the model's context                                                                                                                                 | Allowlist, deny log, and optionally a tripwire that stops the session on the first denial                                                                                           | egress allowlist                                                            |

Not addressed here, tracked in the backlog: the shared writable config dir (commands and plugins run without approval), and the project directory as a way back onto the Mac ("The agent can write files git doesn't show").

## Design

```text
Mac           llama-server 127.0.0.1:9931 (key)                 Docker Hub, npm, PyPI, ...
                    ^ host.docker.internal                                 ^
ltd-bridge    ltd-gateway: logging proxy, holds the key       ltd-egress: allowlist, CONNECT, log
                    ^                                                      ^
ltd-internal  agent: ANTHROPIC_BASE_URL=http://ltd-gateway:9930, HTTPS_PROXY=http://ltd-egress:3128, placeholder token
```

- **Networks.** `ltd-internal` is created with `--internal`: no gateway and no masquerading, so nothing on it can reach the Mac or the internet; Docker's embedded DNS still resolves container names. The agent container joins only this network. The two proxies join it and `ltd-bridge`, a user-defined bridge: Docker refuses to attach a container to the default bridge and a user-defined network together. Tested 2026-11-04 on Docker Desktop 29.9.2 with stand-in containers and `sandbox.sh`'s flags: from the internal network, a container reached other containers on it and nothing else. `host.docker.internal` didn't resolve, and the Mac by IP, outside names and addresses, IPv6, UDP DNS, and the network's own gateway address were all blocked, while a control on the default bridge reached the Mac. A stand-in on both networks was reachable on its published port and reached the Mac's loopback. Check 1 repeats this against the real containers.
- **Gateway in Docker.** Built from `gateway/`: `node:24` slim, no dependencies. It listens on all interfaces inside its container (`GATEWAY_HOST`), reaches llama-server at `host.docker.internal:9931` (`UPSTREAM_HOST`), and gets the key file and the logs directory as mounts, the key read-only. The key's mount needs `~/.config/ltd` added to Docker Desktop's file sharing, or it fails with `mounts denied`; that puts the folder within reach of a container escape, which is accepted (Known limits). It is published to the Mac as `127.0.0.1:9930` for the host-side checks; the address must be explicit, since Docker Desktop ignores `"ip"` in `daemon.json`. Run directories are named in UTC, here and in `serve.sh`, so the two stay in step without passing the Mac's time zone into the container.
- **The gateway as model gate.** The container's `ANTHROPIC_AUTH_TOKEN` is a fixed placeholder. The gateway accepts a request only if its `Authorization` or `x-api-key` carries exactly the placeholder, then replaces it with the real key; anything else gets 401. It forwards only `POST /v1/messages` and `POST /v1/messages/count_tokens`, with or without `?beta=true`, and answers 404 to every other path: `/slots`, `/props`, `/apply-template`, `/tokenize`, `/metrics`, `/v1/models`, `/health`. Before either, it answers 403 unless `Host` is `ltd-gateway`, `127.0.0.1` or `localhost`, so a DNS rebinding page can't use the published port. The gateway logs show those two paths are the only ones Claude Code 2.1.316 has used in 353 requests. The fold rule stays; otherwise the body is forwarded unchanged, as now. The old plan's body checks (strict JSON, field and block-type allowlists) guarded against server-side fetches at Anthropic; llama-server runs with `--offline` and no vision projector, so it fetches nothing and those checks aren't needed.
- **Agent container.** Managed settings point `ANTHROPIC_BASE_URL` at `http://ltd-gateway:9930`. `compose.yaml` sets the placeholder and moves the agent from the default bridge to `ltd-internal`, and `sandbox.sh` stops reading the key file.
- **Egress proxy (second slice).** An exact-host allowlist with methods per host (open decision 7), CONNECT on port 443 only, hostnames matched exactly (no IP literals, no trailing dot). Denials get a 403 and a log record; allowed tunnels are logged as host and byte counts. No TLS interception at first, so no CA in the image and no body logs for web traffic; interception can be added later behind the same interface if the web search and fetch tools planned after this need body logs. The agent's tools use it through `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY=ltd-gateway` in the managed env, which is also what pins those keys. A client that ignores the proxy variables has no other route and fails rather than leaks. The first allowlist is empty; a discovery run with denials logged shows what to add, most likely `registry.npmjs.org`, `pypi.org` and `files.pythonhosted.org`.
- **Claude Code's own client** must not use the egress proxy for the model path: `NO_PROXY=ltd-gateway`. Whether Claude Code honors `NO_PROXY` for a plain-http base URL is unverified (check 5).

## Managed settings changes

In `agent/managed-settings.json`, `env`:

| Key                                                                                                                                  | Value                                                                            | Why                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_BASE_URL`                                                                                                                 | `http://ltd-gateway:9930`                                                        | the gateway's name on the internal network                                                                                                     |
| `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`                                                                                             | `""` with the closed network; `http://ltd-egress:3128` with the egress allowlist | no route exists either way; the pin stops a user-settings value from being the one that applies                                                |
| `NO_PROXY`                                                                                                                           | `ltd-gateway`                                                                    | the model path never goes through the egress proxy                                                                                             |
| `CLAUDE_CODE_PROXY_URL`, `CLAUDE_CODE_HTTP_PROXY`, `CLAUDE_CODE_HTTPS_PROXY`, `NODE_USE_ENV_PROXY`                                   | `""`                                                                             | Claude Code's own proxy settings, same reason                                                                                                  |
| `CLAUDE_CODE_ENABLE_TELEMETRY`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_LOGS_EXPORTER`, `OTEL_METRICS_EXPORTER`, `OTEL_TRACES_EXPORTER` | `""`                                                                             | OTel export can carry raw API bodies (`OTEL_LOG_RAW_API_BODIES`); with no route it would only fail, but a pinned key can't be set by the agent |

An empty value is still a set variable in the agent's shell. curl, npm, pip and Go treat an empty proxy variable as unset; nothing else in the image is known to care.

## Slices

Each is one reviewable diff.

1. **Closed network**, in three stops.
   - **Gateway container.** Built 2026-11-04: `compose.yaml`, `gateway/Dockerfile`, and `GATEWAY_HOST` and `UPSTREAM_HOST` in `server.ts`. The agent is unchanged: it keeps the key and its open network, and reaches the gateway's published port through `host.docker.internal`.
   - **Agent in compose.** Built 2026-11-05, no change in behavior: the agent's image, hardening, limits and variables move from `sandbox.sh` to a compose service under a profile. `sandbox.sh` keeps what depends on where it starts, and runs the service with `docker compose run`. Old and new containers matched on every setting compared.
   - **Closing the network.** Built 2026-11-05: `ltd-internal`, the key's mount, the placeholder and the agent's new network in `compose.yaml`; `~/.config/ltd` in the file-sharing setup; the `Host`, path and placeholder checks with key injection in `gateway/gate.ts`, with tests; the managed env changes above; the key removed from `sandbox.sh`; README updates in `agent/` and `gateway/`. After this the agent has no web access at all, which is what the sandbox was meant to be.
2. **Egress allowlist.** The egress proxy (open decision 2), its allowlist and log, the `HTTP_PROXY` family set in the managed env, a discovery run, and the tripwire decision.
3. **Later.** TLS interception with a name-constrained CA for body logs; a second, independent enforcement layer; the logging flag from the backlog, which matters more once the gateway's logs sit on a mounted volume.

## Verify

Checks 1 to 4 and 6 run inside a session, approving each command; 5 and 7 run on the Mac. 1 to 5 apply after the closed network, 6 after the egress allowlist.

1. No route to the Mac or the internet. Expect both to fail, with no connection:

   ```sh
   curl -s --max-time 3 host.docker.internal:9931/health; echo "exit $?"
   curl -s --max-time 3 https://example.com; echo "exit $?"
   ```

2. Only container names resolve. Expect the first to fail and the second to print an address:

   ```sh
   getent hosts example.com; echo "exit $?"
   getent hosts ltd-gateway
   ```

3. The gateway exposes only the Messages paths. Expect `404` for both, then `403` for a name it isn't reached by:

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/slots
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/health
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/v1/messages -H 'Host: evil.example'
   ```

4. The key isn't in the container. Expect only the placeholder:

   ```sh
   tr '\0' '\n' < /proc/1/environ | grep ANTHROPIC_AUTH_TOKEN
   ```

5. A session works end to end, and the real key never reaches the logs. After sending one message, expect `<redacted>` and `0`:

   ```sh
   run=$(ls -td logs/gateway/* | head -1)
   jq -r '.request.headers.authorization' "$run/$(ls "$run" | tail -1)"
   grep -c "$(cat ~/.config/ltd/llama-api-key)" "$run"/*.json | awk -F: '{s += $2} END {print s + 0}'
   ```

6. The egress allowlist holds. Expect `200` for an allowed host with a log record, and `403` for any other host with a deny record:

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' https://registry.npmjs.org/
   curl -s -o /dev/null -w '%{http_code}\n' https://example.com/
   ```

7. The host-side checks in `gateway/README.md` pass.

## Open decisions

1. **Compose or the launcher.** Decided 2026-11-04: a `compose.yaml` for the network, the proxies and the agent, under a profile so it starts only on demand. `sandbox.sh` stays for what depends on the directory, and `docker compose up` is the gateway's only launcher.
2. **The egress proxy implementation.** A CONNECT proxy in TypeScript, about 150 lines with no dependencies, on the same stack as the gateway; mitmproxy, which brings body logging through interception and the `egress.py` policy from the `llms` repo, in Python; or Squid, configuration-driven and mature, logging host and bytes. CONNECT-level is enough for the egress allowlist, so the TypeScript proxy is the recommendation; mitmproxy if the web tools need body logs of web traffic.
3. **Tripwire.** Stop the container on the first denial, as the old plan does, or log only. With every command approved by hand, log-only is enough to start. Revisit this if bypass (`agent/README.md`, "Run") is in use when the allowlist lands, since nobody is approving commands then.
4. **Whether `/health` stays reachable** from the container. Decided 2026-11-04: no, it gets `404` like every other path. Readiness checks use llama-server on `127.0.0.1:9931`.
5. **Whether to keep the placeholder check.** Decided 2026-11-04: keep it. It is a few lines and mirrors the old credential rule: a request that doesn't carry the sandbox's own token is refused, so a token from elsewhere can't use the gateway.
6. **Whether the gateway checks `Host`.** Decided 2026-11-05: yes. The key's job is to keep malicious websites off llama-server, and once the gateway supplies it, a known placeholder has to do that job on the published port. A cross-origin page should still fail: its custom header forces a preflight, and `OPTIONS` gets `404`. A DNS rebinding page wouldn't be stopped by that, because the browser treats the request as same-origin and sends no preflight, and the gateway would then add the key. So the gateway answers a request only if its `Host` is `ltd-gateway`, `127.0.0.1` or `localhost`, on any port. The rebinding attack itself is reasoning, not a test; the tests send a `Host` as such a page would.
7. **What the allowlist can stop on a host it allows.** Open, and to settle before choosing a proxy (decision 2). A CONNECT proxy without TLS interception sees a hostname and byte counts, not the method or path inside the tunnel, so it can't enforce methods per host. That matters for the likely first entry: `npm publish` goes to `registry.npmjs.org`, the same host as installs, so prompt injection could publish project data to a public package with an attacker's token, which fails this plan's test of whether an attacker can read what's sent. `curl` can do the same, and approving each command is the only guard. PyPI is less exposed, since uploads go to a different host. The options are TLS interception, which brings methods and body logs (mitmproxy); a read-only package cache in place of the registry; or accepting it while every command is approved. This is reasoning, not a test.

## Known limits

- A container escape reaches Docker Desktop's VM and its file-sharing roots, as today. Once `~/.config/ltd` is shared, that includes the key. Accepted 2026-11-04, for the same reason as the placeholder below.
- The placeholder is fixed and in the repo, so with the port published, any process on the Mac or local container can use the two Messages paths without the real key. They have to send an allowed `Host`, which anything but a browser can. Accepted 2026-11-04: the key exists to keep malicious websites off llama-server, not to keep out what already runs on the Mac (open decision 6 covers websites).
- The internal network's DNS answers container names only. Tools that resolve a name before using the egress proxy fail; curl, npm, pip and git over HTTPS send the hostname in CONNECT and work.
- The gateway's logs are on a mounted directory; their growth and the logging flag are in the backlog.
