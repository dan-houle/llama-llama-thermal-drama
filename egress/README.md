# egress

The agent's way to the web, being rebuilt in phases from [`docs/egress-requirements.md`](../docs/egress-requirements.md). This is phase 3: a proxy that opens a tunnel only to an allowed host on port 443, decrypts it with its own certificate, and sends each request in it to that host as a new HTTPS request, logging each tunnel and request. It doesn't yet refuse a request whose names don't match the tunnel's or a method that writes, so compose keeps it off `ltd-internal`, the agent's network.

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
```

At each start the proxy makes a new CA, with `openssl`, and one certificate for every allowed host, then deletes the CA's key. It writes the CA's certificate to `EGRESS_CA_CERT`, `egress/certs/ca.pem` by default, for clients to trust. Nothing else should trust it, and a restart replaces it.

The allowed hosts are in [`src/policy/allowedHosts.ts`](src/policy/allowedHosts.ts). A change takes effect at the next `pnpm start`, or the next `docker compose up`, which rebuilds the image; `docker compose restart` keeps the old one.

[`.env.example`](.env.example) lists each setting at its default. `pnpm start` reads `egress/.env`, and a variable set in the shell wins over the file.

`docker compose up`, from the repo root, runs it beside the gateway, also on `127.0.0.1:3948`. It reads `egress/.env` too, but `compose.yaml` sets the host, port, log file and CA certificate, which win over the file, and the shell doesn't count. The CA certificate lands in `egress/certs/` through a mount, so the commands above work against the container too. To run `pnpm start` at the same time, move it off the container's port: `EGRESS_PORT=3947 pnpm --filter ltd-egress start`. Both write `egress/certs/ca.pem`, so the one started last is the one curl trusts.

The image holds `openssl`, the compiled JavaScript, `package.json` and the runtime dependencies, built in a stage that installs everything from `pnpm-lock.yaml`. `Dockerfile.dockerignore` sends the build only what it copies, so the tests and `egress/.env` stay out.

## Logs

Each line is JSON, to stdout and to `EGRESS_LOG_FILE`.

A request in a tunnel gets one line once its response has ended:

- `request completed` (info) or `request failed` (warn)
- `host`: the CONNECT host, where the request went
- `method`, and `path` with its query
- `status`: the site's, or `502` when the proxy couldn't reach the site or its certificate wasn't trusted. None if the client left first.
- `responseBytes`: the response body, as the site sent it
- `durationMs`, and `error` when something failed: `the client left`, or the error from the site or the connection to it

A tunnel gets one line once it has closed:

- `tunnel closed` (info), or `tunnel refused` or `tunnel failed` (warn)
- `connect`: the CONNECT target, as the client sent it
- `status`: the proxy's answer to the CONNECT: `200`, `400` for a target that isn't `host:port`, or `403` for a host or port not allowed
- `durationMs`; `reason` for a refusal, `host not allowed` or `port not allowed`; and `error` when something failed, such as a client that doesn't trust the CA

A request that isn't a CONNECT gets `403` and a `request refused` line with its method and URL.

## Code

| Path           | What's in it                                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| `src/main.ts`  | Startup: config, logger, certificates, listener                                                                  |
| `src/config/`  | Defaults, and `resolveConfig` to read the variables over them                                                    |
| `src/certs/`   | `issueCertificates`, the CA and leaf made at each start                                                          |
| `src/server/`  | `buildProxyServer`, the listener; `refusePlainRequest`; `sendText`                                               |
| `src/tunnel/`  | `serveTunnel`, one CONNECT from start to its log line; `parseConnectTarget`; `endWithStatus`                     |
| `src/request/` | `forwardRequest`, one request in a tunnel from start to its log line; the options and headers of the new request |
| `src/policy/`  | The allowed hosts, and `connectRefusal`, the check of each CONNECT                                               |
| `src/log/`     | The logger's options, and the tunnel's and request's log lines                                                   |
| `src/util/`    | Small helpers for errors, timing and a client that leaves                                                        |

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
