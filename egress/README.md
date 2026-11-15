# egress

The agent's way to the web, rebuilt in phases from [`docs/egress-requirements.md`](../docs/egress-requirements.md), the last done on 2026-11-15. The proxy opens a tunnel only to an allowed host on port 443 whose addresses are all public, decrypts it with its own certificate, and sends each request in it to that host as a new HTTPS request without its credential headers, logging every tunnel and request. Inside a tunnel, a request gets a `403` if it names any other site, asks for an upgrade, is itself a CONNECT, or has a method and path its host's rules don't allow. Anything that fails closes the connection or stops the proxy, so nothing leaves unchecked or unrecorded. The sandbox reaches it as `ltd-egress:3948` and trusts its CA through a read-only mount ([`agent/README.md`](../agent/README.md), "The container").

```
client ──CONNECT host:443──► ltd-egress:3948
       ◄──TLS, the proxy's certificate──►  ──new HTTPS request──► host:443
```

## Run

From the repo root:

```sh
pnpm --filter ltd-egress start
curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 https://registry.npmjs.org/lodash
HTTPS_PROXY=http://127.0.0.1:3948 NODE_EXTRA_CA_CERTS=egress/certs/ca.pem npm view lodash version
curl -x http://127.0.0.1:3948 https://registry.npmjs.org/lodash   # fails: the CA isn't trusted
curl -x http://127.0.0.1:3948 https://example.com                 # 403: host not allowed
curl -x http://127.0.0.1:3948 http://registry.npmjs.org/lodash    # 403: only HTTPS is allowed
```

Each of these names another site inside an allowed tunnel, and gets a `403` that says why:

```sh
curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 -H 'Host: discord.com' https://registry.npmjs.org/
curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 --request-target https://discord.com/ https://registry.npmjs.org/
printf 'GET / HTTP/1.1\r\nHost: discord.com\r\nConnection: close\r\n\r\n' | openssl s_client -quiet -proxy 127.0.0.1:3948 -connect registry.npmjs.org:443 -servername discord.com
```

Reads go through, and writes to the same hosts get a `403`, such as a `PUT` to the registry, which is how `npm publish` starts:

```sh
HTTPS_PROXY=http://127.0.0.1:3948 NODE_EXTRA_CA_CERTS=egress/certs/ca.pem npm install --prefix "$(mktemp -d)" express
HTTPS_PROXY=http://127.0.0.1:3948 GIT_SSL_CAINFO=egress/certs/ca.pem git clone https://github.com/octocat/Hello-World "$(mktemp -d)"
curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 -X PUT --data '{}' https://registry.npmjs.org/some-package
```

An allowed host whose name resolves to an address that isn't public gets a `403` at the CONNECT. Under `pnpm start`, pointing one at loopback in `/etc/hosts` shows it; remove the line afterwards:

```sh
echo '127.0.0.1 raw.githubusercontent.com' | sudo tee -a /etc/hosts
sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder
curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 https://raw.githubusercontent.com/octocat/Hello-World/master/README   # 403
sudo sed -i '' '/^127\.0\.0\.1 raw\.githubusercontent\.com$/d' /etc/hosts
sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder
```

At each start the proxy makes a new CA, with `openssl`, and one certificate for every allowed host, then deletes the CA's key. It writes the CA's certificate to `EGRESS_CA_CERT`, `egress/certs/ca.pem` by default, for clients to trust. Nothing else should trust it, and a restart replaces it.

The allowed hosts, each with its rules, are in [`src/policy/allowlist.ts`](src/policy/allowlist.ts). A rule lists methods and a pattern for the path with its query, anchored at both ends. A change takes effect at the next `pnpm start`, or the next `docker compose up`, which rebuilds the image; `docker compose restart` keeps the old one. The agent learns the hosts from its rules file, so update [`agent/claude-sandbox.example/rules/sandbox.md`](../agent/claude-sandbox.example/rules/sandbox.md) with any change, and copy it into `~/.claude-sandbox/rules/` again.

[`.env.example`](.env.example) lists each setting at its default. `pnpm start` reads `egress/.env`, and a variable set in the shell wins over the file.

`docker compose up`, from the repo root, runs it beside the gateway, also on `127.0.0.1:3948`. Its two networks are its own: `ltd-agent-egress`, shared with the agent alone, and `ltd-egress-bridge`, for its way out and its published port. It reads `egress/.env` too, but `compose.yaml` sets the host, port, log file and CA certificate, which win over the file, and the shell doesn't count. A mount puts the CA certificate in `egress/certs/`, so the commands above work against the container too, and the agent mounts that folder read-only.

To run `pnpm start` alongside the container, move it off the container's port and give it a log file of its own: `EGRESS_PORT=3947 EGRESS_LOG_FILE=../logs/egress/egress-dev.jsonl pnpm --filter ltd-egress start`. By default both append to `logs/egress/egress.jsonl`, and writes from both sides of Docker Desktop's file sharing can cut each other's lines. Both also write `egress/certs/ca.pem`, and curl and the sandbox trust whichever started last; `docker compose restart egress` makes it the container's again.

The image holds `openssl`, the compiled JavaScript, `package.json` and the runtime dependencies, built in a stage that installs everything from `pnpm-lock.yaml`. `Dockerfile.dockerignore` sends the build only what it copies, so the tests and `egress/.env` stay out.

## Logs

Each line is JSON, to stdout and to `EGRESS_LOG_FILE`. pino writes `level` and `time` first and the message, `msg`, last. The fields between come in the order listed here, so the longest, `headers` and `body`, come at the end. `EGRESS_LOG_LEVEL` sets how much is kept: at `warn` only refusals and failures, and at `error` no records at all.

A request in a tunnel gets one line once its response has ended, or once it has been refused:

- `request completed` (info), or `request refused` or `request failed` (warn)
- `method`; `host`: the CONNECT host, where an allowed request goes; and `path`: the request line's target, with its query
- `status`: the site's; `403` for a refusal; or `502` when the proxy couldn't reach the site or its certificate wasn't trusted. None if the client left first.
- `reason` for a refusal, and `error` when something failed: `the client left`, `the connection to the site was idle for 120 s` ("Limits"), or the error from the site or the connection to it
- `durationMs`, and `responseBytes`: the response body, as the site sent it
- `sni`: the name in the client's TLS handshake, if it sent one, and `address`: the host's address, which the tunnel checked and sends each request to
- `headers`: every header the client sent, by lowercase name, each with every value sent. `authorization`, `proxy-authorization`, `cookie` and `x-api-key` show as `[Redacted]` and never reach the site, but a credential in a path, query or body is logged and sent as it came.
- `body`: for a request with a body, refused or not, its `size` and `sha256`, and its first 64 KiB as `text` when that's UTF-8 or as `base64` otherwise, with `truncated` saying whether the body was longer. None for a request without one.

A request is refused unless its SNI and its one `Host` header are the CONNECT host, exactly, its request line is a plain path, and it has no `Upgrade` header. `Host` may add `:443`. Then one of the CONNECT host's rules must allow its method and path: `GET` and `HEAD` of any path on the registry, raw files and the API, and on `github.com` only the two requests of a `git clone` or `git fetch`. So `npm install`'s audit `POST` is refused, which npm doesn't report; the sandbox turns audits off. The reasons are `SNI doesn't match the tunnel`, `request line must be a plain path`, `needs exactly one Host header`, `Host doesn't match the tunnel`, `upgrades not allowed` and `method or path not allowed`. A CONNECT inside a tunnel is refused too, as `CONNECT not allowed in a tunnel`. Before answering, a refusal reads the request's body, up to 16 MiB, so the client gets the `403` instead of a reset connection.

A tunnel gets one line once it has closed:

- `tunnel closed` (info), or `tunnel refused` or `tunnel failed` (warn)
- `connect`: the CONNECT target, as the client sent it
- `status`: the proxy's answer to the CONNECT: `200`, `400` for a target that isn't `host:port`, `403` for a host, port or address not allowed, or `502` when the host can't be resolved. None if the client left during the lookup.
- `reason` for a refusal: `host not allowed`, `port not allowed`, or `host resolves to <address>, which isn't public`; and `error` when something failed, such as a failed lookup, `the client left`, a body Node's parser found bad, or one of the limits below
- `durationMs`, and `requests`: how many requests the tunnel carried, refused ones included

A tunnel that opened, with a `200`, and carried no requests usually means the client doesn't trust the proxy's CA. Node's client, and so npm, finishes the handshake, then checks the certificate and hangs up, which leaves `tunnel closed` with no error. curl and git on the Mac reset the connection during the handshake, which leaves `tunnel failed` with `read ECONNRESET`.

Once a CONNECT's host and port are allowed, the proxy looks up the host's IPv4 addresses, once per tunnel. If any address is private, loopback, link-local or otherwise not on the public internet, the tunnel is refused, since the proxy's network reaches the Mac. Otherwise every request in the tunnel goes to the first address, by the host's name, so the site's certificate is still checked against that name.

Outside a tunnel, any request but a CONNECT, such as a plain-HTTP request sent through the proxy, gets a `403` saying `only HTTPS is allowed`, and a `request refused` line with only its `method`, `url`, `status`, `reason` and `headers`.

## Limits

Each is a setting in [`.env.example`](.env.example), shown here at its default:

- **256 open connections** (`EGRESS_MAX_CONNECTIONS`). Node resets each connection past the cap as it arrives, and the proxy logs `connection dropped` (warn) with `maxConnections`. A tunnel counts until it closes. Requests sent back to back in one tunnel, without waiting for answers, all go to the site at once, so the cap doesn't bound requests in flight ([`docs/backlog.md`](../docs/backlog.md), "One request at a time per tunnel").
- **10 seconds for the TLS handshake** (`EGRESS_HANDSHAKE_SECONDS`), from the CONNECT's `200`. The tunnel fails with `TLS handshake took over 10 s`.
- **10 minutes with nothing moving in a tunnel** (`EGRESS_TUNNEL_IDLE_SECONDS`). The tunnel fails with `tunnel idle for 600 s`. Between requests, Node's keep-alive limit closes a tunnel sooner, about 6 seconds after its last response, as `tunnel closed`.
- **2 minutes with nothing moving on a request's connection to its site** (`EGRESS_SITE_IDLE_SECONDS`). Before the response the client gets a `502`, and partway through its response is cut off. Either way the request fails with `the connection to the site was idle for 120 s`. Keep this below the tunnel's limit, so a stalled request is ended by this one and its line says why.

The idle limits count bytes either way, so a download, upload or clone that keeps moving is never cut off. Outside a tunnel, Node answers `408`, with no line, to a connection that hasn't sent a whole request head within 60 seconds.

## Failures

- **Bytes Node's HTTP parser rejects** get its `400`, or `431` for headers over 16 KiB, outside a tunnel or in one. That includes framing two parsers could read differently, such as `Content-Length` with `Transfer-Encoding`, two lengths, or a folded header. Nothing is logged for them (decided 2026-11-15, `docs/egress-requirements.md`, L4).
- **A body Node finds bad partway through,** such as a `Transfer-Encoding` that isn't `chunked` or a broken chunk, gets its `400` once the proxy has the request. The site never gets that request whole. Its line is `request failed` with `the client left`, and the tunnel's line names the parse error.
- **Framing Node accepts** goes out as framing of its own: chunked, without the client's codings or chunk extensions, or the `Content-Length` Node read, so `010` goes out as `10`.
- **A bug in the proxy's own handling** closes the connection and logs `tunnel handler failed` with the CONNECT target, or `request handler failed` with the request's `method`, `host` and `path`, at error level, in place of the usual line.
- **A log file that can't be opened at start** stops the proxy before it listens, with `ltd-egress: cannot open EGRESS_LOG_FILE:` and the cause on stderr. So do the certificates failing and the port being taken, logged as `cannot make the certificates` and `cannot listen`.
- **A record that can't be written later,** such as on a full disk, crashes the proxy with Node's error on stderr, so nothing goes out unrecorded. Restart it once the log can be written.
- **A tunnel still open when the proxy stops or crashes** ends with it and leaves no line, though a request in flight may have sent part of its body (accepted 2026-11-15, `docs/egress-requirements.md`, open decision 5).

## Code

| Path           | What's in it                                                                                                                                                                        |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.ts`  | Startup: config, logger, certificates, listener                                                                                                                                     |
| `src/config/`  | Defaults, and `resolveConfig` to read the variables over them                                                                                                                       |
| `src/certs/`   | `issueCertificates`, the CA and leaf made at each start                                                                                                                             |
| `src/server/`  | `buildProxyServer`, the listener; `refusePlainRequest`; `sendText`                                                                                                                  |
| `src/tunnel/`  | `serveTunnel`, one CONNECT from start to its log line; `parseConnectTarget`; `lookupAddresses`; `endWithStatus`                                                                     |
| `src/request/` | `serveRequest`, one request in a tunnel from start to its log line; `refuseRequest` and `refuseConnectInTunnel`; the options and headers of the new request                         |
| `src/policy/`  | The allowlist and its rules; the credential headers; `connectRefusal` and `addressRefusal`, the checks of each CONNECT; and `requestRefusal`, the check of each request in a tunnel |
| `src/log/`     | The logger's options, and the tunnel's and request's log lines                                                                                                                      |
| `src/util/`    | Small helpers for errors, timing and a client that leaves                                                                                                                           |

Messages follow one rule (decided 2026-11-14):

- The proxy's own answers to clients start with `ltd-egress:`, through `sendText` and `endWithStatus`, so a client can tell them from a site's.
- Plain-text messages on stderr start with `ltd-egress:` too, the program's name.
- Log lines are JSON with no prefix, since the stream or file they're in already says where they came from.

## Development

From `egress/`:

```sh
pnpm check              # type check
pnpm test               # unit tests, no connections
pnpm test:integration   # the proxy over loopback, with a local HTTPS site
pnpm lint
pnpm format             # or pnpm format:check
pnpm check-all          # all of the above, checking only
```

The certificate tests and the integration tests run `openssl`.
