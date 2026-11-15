# Egress control

How the agent gets a narrow way back to the web. Since egress phase 8 (2026-11-14), its container reaches the gateway and the egress proxy, and nothing else (`agent/README.md`, "The container"). Web traffic goes through the proxy, never through the gateway.

## Threat model

The threat is exfiltration after prompt injection, including through fetched pages. For each destination, ask whether an attacker can read what is sent there.

The rules that follow:

- The container holds no real credentials. The gateway holds `llama-server`'s key and refuses any request without the sandbox's own placeholder, so a token from elsewhere can't use it.
- Every way out logs, and a denied request leaves a record.
- A client that ignores the proxy settings has no other route, so it fails rather than leaks.

The shared config dir and the project directory as a way back onto the Mac are separate problems, tracked in the [backlog](backlog.md).

## Design

This section describes the first version of the proxy, last in git at `678482a` and removed in `2e5d341`. `egress/` is being rebuilt in phases from [`egress-requirements.md`](egress-requirements.md) on the same approach, and [`egress/README.md`](../egress/README.md) describes the code as it is now.

The proxy, `ltd-egress`, is a TypeScript server on Node's own TLS and HTTP code, with no npm dependencies, like the gateway. It joins `ltd-internal` and `ltd-bridge`, as the gateway does, and the agent stays on `ltd-internal` alone. The proxy terminates TLS, so it can check the method, path and `Host` of each request ("Why it terminates TLS").

- **Policy.** Deny by default, on port 443 only. `egress/allowlist.json` names exact hosts with rules per host, and it lives in this repo because the agent can write to the project. Hostnames match exactly: no IP literals, no trailing dot.
- **Names.** The CONNECT target, the client's SNI and the `Host` header must match on every request in a tunnel, and the request line must be a plain path, since a server routes `GET https://other.example/` by its URL. Anything else gets a `403` and a log record.
- **Credentials.** The proxy drops `authorization` and `cookie` from every request, so a token the agent finds or is fed is useless. This rules out private registries and private repos.
- **Protocols.** HTTP/1.1 over TLS only, with no plain HTTP, WebSockets, upgrades or CONNECT inside a tunnel.
- **Framing.** A request whose body length two parsers could read differently, the basis of request smuggling, is refused before its body is read, as mitmproxy's `validate_headers` refuses it: `Content-Length` with `Transfer-Encoding`, either one repeated, a `Content-Length` that isn't plain digits, or `Transfer-Encoding` other than `chunked` or before HTTP/1.1. Node's parser catches some of these, and `src/policy/bodyRefusal.ts` the rest.
- **Outbound.** An allowed request is sent as a new request built from its parsed fields, never as the client's bytes. Certificate checks stay on, against Node's bundled roots. The proxy resolves the name itself, refuses it if any IPv4 address isn't public, since `ltd-bridge` can reach the Mac, and connects only to an address it checked.
- **Limits.** A request body over 16 MiB is refused: before it's read if it declares its size, or when it passes the limit if it doesn't. Bodies stream in both directions, so neither is held in memory, and the log keeps at most 64 KiB of each request body, so the disk grows with the number of requests, not their size. Tunnels and outbound connections idle for 10 minutes are closed.
- **Failure.** Any error refuses the request. Nothing reaches a server except through the one `https.request` call in `Forwarder`, which comes after every check, and a check that throws refuses. A log write that fails is reported on the console and doesn't change the answer. Requests Node's HTTP parser rejects are logged as `malformed request`. Anything that fails at startup stops the proxy: the allowlist, the log directory, `openssl` or writing the CA certificate.
- **Logs.** One JSON line per request in `logs/egress/<timestamp>/requests.jsonl`, with time, decision, reason, method, CONNECT target, SNI, `Host`, path with query, status, response bytes and the address connected to, plus `error` when something failed. A refused request is written once its body has arrived, and an allowed one when its response ends. Request headers are logged with `authorization`, `x-api-key`, `proxy-authorization` and `cookie` redacted. Request bodies are logged up to 64 KiB, plus total size and SHA-256. Response bodies aren't logged.
- **Turning logs off.** `EGRESS_LOG=full|meta|off`, with the backlog's log controls. `off` means off, with a warning at start: the threat model says every way out logs, but Privacy principle 5 lets users opt out.
- **CA.** Node can read certificates but not create them, so at each start the proxy runs `openssl` to make a new CA and sign one leaf for the allowlisted hosts. The CA's key is deleted with its temporary directory right after, on a tmpfs in Docker, so a compromised proxy can't mint certificates for other names. Changing the allowlist needs a proxy restart, and the proxy starts in about a tenth of a second. The certificate reaches the agent through a read-only shared volume, so the image holds no CA and the Mac never trusts it.
- **Agent settings.** `agent/managed-settings.json` sets `HTTP_PROXY`, `HTTPS_PROXY` and `ALL_PROXY` to `http://ltd-egress:3948`, replacing today's `""`. It also points `NODE_EXTRA_CA_CERTS`, `CURL_CA_BUNDLE`, `SSL_CERT_FILE`, `PIP_CERT` and `GIT_SSL_CAINFO` at the CA, and sets `npm_config_audit=false`, because `npm install`'s audit `POST` would otherwise be denied every time. `NO_PROXY=ltd-gateway` keeps the model path off the proxy; whether Claude Code honors it for a plain-http base URL is unverified. The entrypoint refuses to start if the CA file is missing.
- **Code.** `egress/` is a pnpm workspace package like `gateway/` (`egress/README.md`): the decisions are pure, in `src/policy/`, and the classes around them handle the connections from the sandbox in `src/inbound/`, the connections to the sites in `src/outbound/`, and the log. The image is `node:24-trixie-slim` plus Debian's `openssl` package, running the JavaScript a build stage compiles with `tsc`. On the Mac, Node runs the TypeScript directly, without Docker.

### First allowlist

| Host                        | Allowed                                                                                            | For                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `registry.npmjs.org`        | GET, HEAD                                                                                          | Installs, not `npm publish`                                                                  |
| `github.com`                | `GET /<owner>/<repo>/info/refs?service=git-upload-pack` and `POST /<owner>/<repo>/git-upload-pack` | `git clone` and `git fetch`, not `git push`                                                  |
| `raw.githubusercontent.com` | GET, HEAD                                                                                          | Single files from public repos                                                               |
| `api.github.com`            | GET, HEAD                                                                                          | Issues, pull requests and comments, at GitHub's unauthenticated limit of 60 requests an hour |

A discovery run with denials logged shows what to add, and each entry is added by hand after review. PyPI (`pypi.org`, `files.pythonhosted.org`) waits until a project or the image brings a package tool, since `ltd-agent` has no `pip`, `uv` or `pipx`. `codeload.github.com` tarballs stay out until something needs them.

The first version's image passed a run from `ltd-agent` against the real hosts on 2026-11-07: `npm install`, a full `git clone`, a raw file and an API read worked, while `git push`, a `PUT` to npm, an SNI swap and an unlisted host got `403`.

### Why it terminates TLS

A CONNECT tunnel shows the proxy one name, and nothing ties the rest of the tunnel to it. CDNs pick the site from the names inside, so a tunnel to an allowed host can reach other sites on the same CDN, an attacker's among them. On 2026-11-06, `curl --connect-to` opened the same connection a tunnel would:

| Client sent                                                          | Result                                      |
| -------------------------------------------------------------------- | ------------------------------------------- |
| SNI and `Host` `discord.com`, to npm's Cloudflare address            | Discord's page, with a valid certificate    |
| SNI `registry.npmjs.org`, `Host: discord.com`                        | `403` from Cloudflare                       |
| SNI `files.pythonhosted.org`, `Host: www.reddit.com`, on Fastly      | `200` from Reddit                           |
| SNI `files.pythonhosted.org`, `Host: www.theguardian.com`, on Fastly | `421`, so Fastly's check varies by customer |

Reading SNI without terminating TLS needs no CA and stops the first case, but not the third, where the log would name PyPI while the data went to Reddit. It also can't see a method or path, and `npm publish` goes to the same host as installs, so prompt injection could publish project data to a public package with an attacker's token. That fails the threat model's test, and so would `git push` to a public repo. ECH could also hide the real SNI, which is reasoning, not a test.

Terminating costs a CA setting per runtime. A tool that doesn't trust the CA fails, which is loud and safe.

## Verify

Run checks 1 to 5 inside a session, approving each command, and checks 6 and 7 on the Mac.

1. No route to the Mac or the internet except through the proxy. `--noproxy '*'` skips the proxy. Expect `exit 6` twice, since neither name resolves, then `exit 7`, no route to an address.

   ```sh
   curl -s --max-time 3 --noproxy '*' host.docker.internal:9931/health; echo "exit $?"
   curl -s --max-time 3 --noproxy '*' https://example.com; echo "exit $?"
   curl -s --max-time 3 --noproxy '*' https://1.1.1.1; echo "exit $?"
   ```

2. Only container names resolve. Expect the first to fail and the other two to print an address:

   ```sh
   getent hosts example.com; echo "exit $?"
   getent hosts ltd-gateway
   getent hosts ltd-egress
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

5. The egress allowlist holds. Expect `200` for an allowed host, with `tunnel closed` and `request completed` lines in `logs/egress/egress.jsonl`. Then the proxy's `403` twice: to the CONNECT for any other host, with a `tunnel refused` line, and to plain HTTP, with a `request refused` line. A refused CONNECT leaves `http_code` at `000`, so the second command reads `http_connect`.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' https://registry.npmjs.org/
   curl -s -o /dev/null -w '%{http_connect}\n' https://example.com/
   curl -s -o /dev/null -w '%{http_code}\n' http://registry.npmjs.org/
   ```

6. On the Mac, the gateway and the proxy share no network. Expect `exit 2` twice, since neither resolves the other's name:

   ```sh
   docker exec ltd-gateway getent hosts ltd-egress; echo "exit $?"
   docker exec ltd-egress getent hosts ltd-gateway; echo "exit $?"
   ```

7. On the Mac, the checks in `gateway/README.md` pass.

## Decisions

Settled 2026-11-07.

1. **The proxy's implementation: TypeScript, with no dependencies.** It runs on Node's TLS and HTTP code, the same stack as the gateway, so it adds no packages and runs on the Mac without Docker. mitmproxy was chosen first, built and tested, then dropped the same day: it added 41 packages and the repo's first Python, and much of its addon worked around defaults that fail open. Its test cases carried over. What we give up is HTTP/2 and WebSockets ready-made, if the web tools ever need them.
2. **Tripwire: log only.** Denials will be routine during discovery, so stopping on the first one would cut off real work. Decide again before "Make bypass the default" lands, since nobody is approving commands then. A latch in the proxy, denying everything after the first denial until it restarts, looks best. Stopping the container from the proxy would need the Docker socket, which must never be in that container.
3. **What the allowlist can stop on a host it allows: methods and paths.** Terminating TLS lets it refuse `npm publish` and `git push` on hosts that also serve reads. A read-only mirror was the other option, but it would need one per ecosystem, and approving each command isn't a firm boundary (Security principle 2).

Later: a second, independent enforcement layer, and the web search and fetch tools, which reopen response-body logging and HTTP/2. A name-constrained CA was dropped: it would be reissued with each allowlist change, for little gain, since only the sandbox trusts the CA.

## Known limits

- A container escape reaches Docker Desktop's VM and its file-sharing roots, including the key in `~/.config/ltd`. Accepted 2026-11-04: the key exists to keep malicious websites off `llama-server`, not to keep out what already runs on the Mac.
- The placeholder is fixed and in the repo, so any process on the Mac or local container can use the two Messages paths through the published port. They have to send an allowed `Host`, which anything but a browser can. Accepted 2026-11-04, for the same reason.
- The internal network's DNS answers container names only. Tools that resolve a name before using the egress proxy fail; curl, npm, pip and git over HTTPS send the hostname in CONNECT and work.
- Each runtime needs its own setting to trust the proxy's CA, and a tool that ships its own list of trusted CAs ignores the usual ones: git needed `GIT_SSL_CAINFO`. Such a tool fails rather than leaks. uv, Bun, Cargo, Go and Java are untested, and none is in the image or has its registry on the allowlist yet.
- Clone and download counts are visible to a repo's or package's owner, so repeated fetches could leak a little data very slowly. This is reasoning, not a test.
- Any public repo or package the agent reads is untrusted input, as Security principle 1 assumes.
