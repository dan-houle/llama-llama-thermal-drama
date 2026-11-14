# egress

The agent's way to the web, being rebuilt in phases from [`docs/egress-requirements.md`](../docs/egress-requirements.md). This is phase 1: a proxy that opens a tunnel for any CONNECT and logs each one. It allows every host and can't see inside a tunnel, so don't point the agent at it. Compose doesn't start it.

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
```

`src/config/defaults.ts` has the settings, each overridden by a variable of the same name: `EGRESS_HOST` (`127.0.0.1`), `EGRESS_PORT` (`3948`), `EGRESS_LOG_LEVEL` (`info`) and `EGRESS_LOG_FILE` (`logs/egress/egress.jsonl`). `pnpm start` reads them from `egress/.env`: copy [`.env.example`](.env.example), which lists each at its default. A variable set in the shell wins over the file.

## Logs

Each line is JSON, to stdout and to `EGRESS_LOG_FILE`. A tunnel gets one line once both sides have closed:

- `tunnel closed` (info) or `tunnel failed` (warn)
- `connect`: the CONNECT target, as the client sent it
- `status`: the proxy's answer to the CONNECT: `200`, `400` for a target that isn't `host:port`, or `502` when it can't connect
- `bytesSent` and `bytesReceived`: to and from the site
- `durationMs`, and `error` when something failed

A request that isn't a CONNECT gets `403` and a `request refused` line with its method and URL.

## Code

| Path          | What's in it                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------- |
| `src/main.ts` | Startup: config, logger, listener                                                            |
| `src/config/` | Defaults, and `resolveConfig` to read the variables over them                                |
| `src/server/` | `buildProxyServer`, the listener; `refusePlainRequest`                                       |
| `src/tunnel/` | `relayTunnel`, one CONNECT from start to its log line; `parseConnectTarget`; `endWithStatus` |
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
