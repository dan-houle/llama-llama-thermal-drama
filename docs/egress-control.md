# Egress control

The plan for giving the agent a narrow way back to the web. Today it has none: its container reaches only the gateway (`agent/README.md`, "The container"). Web traffic will go through a separate egress proxy, never through the gateway.

## Threat model

The threat is exfiltration after prompt injection, including through fetched pages. For each destination, ask whether an attacker can read what is sent there.

The rules that follow:

- The container holds no real credentials. The gateway holds `llama-server`'s key and refuses any request without the sandbox's own placeholder, so a token from elsewhere can't use it.
- Every way out logs, and a denied request leaves a record.
- A client that ignores the proxy settings has no other route, so it fails rather than leaks.

The shared config dir and the project directory as a way back onto the Mac are separate problems, tracked in the [backlog](backlog.md).

## Design

The proxy, `ltd-egress`, joins `ltd-internal` and `ltd-bridge`, as the gateway does. The agent stays on `ltd-internal` alone.

- **Policy.** An exact-host allowlist with methods per host (open decision 3), and CONNECT on port 443 only. Hostnames match exactly: no IP literals, no trailing dot.
- **Logs.** Denials get a `403` and a log record. Allowed tunnels are logged as host and byte counts.
- **No TLS interception at first,** so no CA in the image and no body logs for web traffic. It can be added later behind the same interface if the planned web search and fetch tools need body logs.
- **Agent settings.** `agent/managed-settings.json` sets `HTTP_PROXY`, `HTTPS_PROXY` and `ALL_PROXY` to `http://ltd-egress:3128`, replacing today's `""`. `NO_PROXY=ltd-gateway` keeps the model path off the proxy; whether Claude Code honors it for a plain-http base URL is unverified.
- **First allowlist.** Empty. A discovery run with denials logged shows what to add, most likely `registry.npmjs.org`, `pypi.org` and `files.pythonhosted.org`.

Later: TLS interception with a name-constrained CA for body logs, and a second, independent enforcement layer.

## Verify

Run checks 1 to 5 inside a session, approving each command. Check 5 applies once the allowlist exists.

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

3. The gateway exposes only the Messages paths. Expect `404` for all three: two paths it doesn't serve, and a name it isn't reached by.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/slots
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/health
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/anthropic/v1/messages -X POST -H 'Host: evil.example'
   ```

4. The key isn't in the container. Expect only the placeholder:

   ```sh
   tr '\0' '\n' < /proc/1/environ | grep ANTHROPIC_AUTH_TOKEN
   ```

5. The egress allowlist holds. Expect `200` for an allowed host with a log record, and `403` for any other host with a deny record. A session that still works end to end settles the `NO_PROXY` question.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' https://registry.npmjs.org/
   curl -s -o /dev/null -w '%{http_code}\n' https://example.com/
   ```

6. On the Mac, the checks in `gateway/README.md` pass.

## Open decisions

1. **The proxy's implementation.** A CONNECT proxy in TypeScript, about 150 lines with no dependencies, on the same stack as the gateway; mitmproxy, in Python, which adds body logging through interception; or Squid, configuration-driven and mature, logging host and bytes. CONNECT-level is enough for the allowlist, so TypeScript is the recommendation, or mitmproxy if the web tools need body logs.
2. **Tripwire.** Stop the container on the first denial, or log only. While commands need approval, log-only is enough to start, though edits don't ask, so an approved command can run code you haven't seen. Revisit this if bypass (`agent/README.md`, "Run") is in use when the allowlist lands, since nobody is approving commands then.
3. **What the allowlist can stop on a host it allows.** Settle this before decision 1. A CONNECT proxy without TLS interception sees a hostname and byte counts, not the method or path inside the tunnel, so it can't enforce methods per host. That matters for the likely first entry: `npm publish` goes to `registry.npmjs.org`, the same host as installs, so prompt injection could publish project data to a public package with an attacker's token, which fails the threat model's test. `curl` can do the same, and approving each command is the only guard, a weaker one since edits don't ask: an approved `npm test` can run a script the agent wrote unseen. PyPI is less exposed, since uploads go to a different host. The options are TLS interception, which brings methods and body logs (mitmproxy); a read-only package cache in place of the registry; or accepting it while commands need approval. This is reasoning, not a test.

## Known limits

- A container escape reaches Docker Desktop's VM and its file-sharing roots, including the key in `~/.config/ltd`. Accepted 2026-11-04: the key exists to keep malicious websites off `llama-server`, not to keep out what already runs on the Mac.
- The placeholder is fixed and in the repo, so any process on the Mac or local container can use the two Messages paths through the published port. They have to send an allowed `Host`, which anything but a browser can. Accepted 2026-11-04, for the same reason.
- The internal network's DNS answers container names only. Tools that resolve a name before using the egress proxy fail; curl, npm, pip and git over HTTPS send the hostname in CONNECT and work.
