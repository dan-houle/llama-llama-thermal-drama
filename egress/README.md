# egress

The agent's way to the web, being rebuilt in phases from [`docs/egress-requirements.md`](../docs/egress-requirements.md). This is phase 2: a proxy that opens a tunnel only to an allowed host on port 443, and logs each CONNECT. It can't see inside a tunnel, so a tunnel to an allowed host can still reach any site on the same CDN, and compose keeps it off `ltd-internal`, the agent's network.

```
client ──CONNECT host:443──► ltd-egress:3948 ──TCP──► host:443
       ◄──── TLS bytes, relayed unread, both ways ────►
```

## Run

From the repo root:

```sh
pnpm --filter ltd-egress start
curl -x http://127.0.0.1:3948 https://registry.npmjs.org/lodash
HTTPS_PROXY=http://127.0.0.1:3948 npm view lodash version
curl -x http://127.0.0.1:3948 https://example.com   # 403: host not allowed
```

The allowed hosts are in [`src/policy/connectRefusal.ts`](src/policy/connectRefusal.ts). A change takes effect at the next `pnpm start`, or the next `docker compose up`, which rebuilds the image; `docker compose restart` keeps the old one.

[`.env.example`](.env.example) lists each setting at its default. `pnpm start` reads `egress/.env`, and a variable set in the shell wins over the file.

`docker compose up`, from the repo root, runs it beside the gateway, also on `127.0.0.1:3948`. It reads `egress/.env` too, but `compose.yaml` sets the host, port and log file, which win over the file, and the shell doesn't count. To run `pnpm start` at the same time, move it off the container's port: `EGRESS_PORT=3947 pnpm --filter ltd-egress start`.

The image holds the compiled JavaScript, `package.json` and the runtime dependencies, built in a stage that installs everything from `pnpm-lock.yaml`. `Dockerfile.dockerignore` sends the build only what it copies, so the tests and `egress/.env` stay out.

## Logs

Each line is JSON, to stdout and to `EGRESS_LOG_FILE`. A tunnel gets one line once both sides have closed:

- `tunnel closed` (info), or `tunnel refused` or `tunnel failed` (warn)
- `connect`: the CONNECT target, as the client sent it
- `status`: the proxy's answer to the CONNECT: `200`, `400` for a target that isn't `host:port`, `403` for a host or port not allowed, or `502` when it can't connect
- `bytesSent` and `bytesReceived`: to and from the site
- `durationMs`; `reason` for a refusal, `host not allowed` or `port not allowed`; and `error` when something failed

A request that isn't a CONNECT gets `403` and a `request refused` line with its method and URL.

## Code

| Path          | What's in it                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------- |
| `src/main.ts` | Startup: config, logger, listener                                                            |
| `src/config/` | Defaults, and `resolveConfig` to read the variables over them                                |
| `src/server/` | `buildProxyServer`, the listener; `refusePlainRequest`                                       |
| `src/tunnel/` | `relayTunnel`, one CONNECT from start to its log line; `parseConnectTarget`; `endWithStatus` |
| `src/policy/` | `connectRefusal`, the allowed hosts and the check of each CONNECT                            |
| `src/log/`    | The logger's options, and the tunnel's log line                                              |
| `src/util/`   | Small helpers for errors, timing and promises                                                |

## Development

From `egress/`:

```sh
pnpm check              # type check
pnpm test               # unit tests, no connections
pnpm test:integration   # the proxy over loopback, with a local site
pnpm lint
pnpm format             # or pnpm format:check
pnpm check-all          # all of the above, checking only
```
