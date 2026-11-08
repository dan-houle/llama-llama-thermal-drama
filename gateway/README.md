# gateway

A logging proxy between Claude Code and `llama-server`: it forwards only what its gate allows, adds `llama-server`'s key, and records every request and response.

```
Claude Code (Docker) ──► ltd-gateway:9930 (Docker) ──► llama-server 127.0.0.1:9931 (Mac)
```

Responses stream through as they arrive, and requests go unchanged except for the fold rule. No runtime npm dependencies.

## Run

`docker compose up`, from the repo root, runs it with one console line per request. Each start rebuilds the image, so it needs Docker Hub, and the npm registry when dependencies or the base image change.

`GATEWAY_PORT` sets the port published on `127.0.0.1` (default 9930); the agent doesn't use it. `UPSTREAM_PORT` sets `llama-server`'s port (default 9931). `GATEWAY_FOLD_SYSTEM=0` turns the fold rule off.

## The container

The image holds only the compiled JavaScript and `package.json`. Its build stage installs the build tools from `pnpm-lock.yaml` and runs `pnpm build`; pnpm's store stays in Docker's build cache, so a reinstall downloads only what's new.

`compose.yaml` runs it as `node` (uid 1000) with no capabilities, `no-new-privileges`, a read-only root filesystem, and limits of 1 CPU, 1 GB and 256 processes. It mounts `logs/gateway/` read-write and the key file read-only, so this repo and `~/.config/ltd` must be shared with Docker Desktop. Without the key file the container doesn't start.

`llama-server` runs on the Mac for the Metal GPU, and the gateway reaches it at `host.docker.internal`. The gateway is on `ltd-bridge`, for that route and its published port, and on `ltd-internal`, the agent's only network.

## The gate

The agent holds a fixed placeholder, `ltd-sandbox-placeholder`, instead of `llama-server`'s key. `src/gate.ts` checks, in order:

| The request needs                                                                     | Otherwise |
| ------------------------------------------------------------------------------------- | --------- |
| A `Host` of `ltd-gateway`, `127.0.0.1` or `localhost`, on any port                    | `403`     |
| `POST` to `/v1/messages` or `/v1/messages/count_tokens`, with or without `?beta=true` | `404`     |
| The placeholder, as `Authorization: Bearer <placeholder>` or `x-api-key`              | `401`     |

A request that passes gets the real key in place of the placeholder. Nothing else is reachable, `/slots` and `/health` included. The placeholder isn't secret, so the `Host` check is what keeps websites out: a page using DNS rebinding reaches the port under its own domain, which the browser sends as `Host`, and its cross-origin preflight, an `OPTIONS`, gets `404`. The unit tests send that `Host`; the attack itself is untested.

Bodies aren't inspected: `llama-server` runs with `--offline` and no vision projector, so nothing in a body can make it fetch.

## The fold rule

Claude Code doesn't recognize the model, so it sends some reminders, starting with the environment details, as `role: "system"` entries inside `messages`. Qwen's templates accept a system message only at the start, so `llama-server` answers `500` and Claude Code retries until it gives up.

On both Messages paths, `src/fold-system.ts` turns each such entry into a `role: "user"` message in the same position, wrapped in `<system-reminder>` tags unless it already is. Nothing moves, so earlier history renders the same and the prompt cache stays valid. Appending to the previous user message instead would put the reminder ahead of that message's tool results, since `llama-server` renders text first.

## Logs

Each run writes one JSON file per request to `logs/gateway/<timestamp>/`, in UTC and created with the first request; the startup line shows its path in the container. Files are named `<seq>-<class>.json`, e.g. `0007-main.json`, after Claude Code's `x-claude-code-request-class` header (`main`, `subagent`, `compaction` or `auxiliary`), or `none`.

Each file holds `seq`, `started_at`, `timings_ms`, `request` and `response`, as sent and received. `folded` and `forwarded_body` appear when the fold rule changed the request, `refused` when the gate refused it, and `error` when the upstream was unreachable or the client left early.

`authorization`, `x-api-key`, `proxy-authorization` and `cookie` are logged as `<redacted>`. Everything else is logged as sent, including your code and prompts, which is why `logs/` is gitignored. The console prints one line per request, e.g. `0007 main POST /v1/messages 200 1.8s folded=1`.

## Development

From the repo root, with [pnpm](https://pnpm.io/installation) installed:

```sh
pnpm install --filter '!ltd-agent'
pnpm check          # type check
pnpm test
pnpm lint
pnpm format         # or pnpm format:check
pnpm build          # compiles to dist/, as the image does
```

`pnpm --filter ltd-gateway start` runs it without Docker. It needs `GATEWAY_CLIENT_TOKEN`; `src/server.ts` lists every variable.

## Verify

Run from the repo root with the server and the gateway up:

```sh
auth="Authorization: Bearer ltd-sandbox-placeholder"
tokens() { curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/v1/messages/count_tokens -H 'content-type: application/json' -d '{"model":"m","messages":[{"role":"user","content":"hi"}]}' "$@"; }
```

1. Traffic passes with the placeholder. Expect `ok` from the server, then `200` through the gateway.

   ```sh
   curl -s localhost:9931/health; echo
   tokens -H "$auth"
   ```

2. The gate refuses the rest. Expect `401` with no token, `401` with the real key, `404` for two other paths, and `403` for another `Host`.

   ```sh
   tokens
   tokens -H "Authorization: Bearer $(cat ~/.config/ltd/llama-api-key)"
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/health
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/slots -H "$auth"
   tokens -H "$auth" -H 'Host: evil.example'
   ```

3. The key never reaches the logs. Expect `<redacted>`, then `0`.

   ```sh
   run=$(ls -td logs/gateway/* | head -1)
   jq -r '.request.headers.authorization' "$run/$(ls "$run" | tail -1)"
   grep -c "$(cat ~/.config/ltd/llama-api-key)" "$run"/*.json | awk -F: '{s += $2} END {print s + 0}'
   ```

4. Claude Code goes through the gateway. Start a session (`agent/sandbox.sh`) and send one message: each request gets a console line and a file named after its class.

5. The fold rule works. The first `main` request shows `folded=1` and status `200`, and its roles go from `["user","system"]` as sent to `["user","user"]` as forwarded.

   ```sh
   f=$(ls "$run"/*-main.json | head -1)
   jq -r '.response.status' "$f"
   jq -c '[.request.body.messages[].role], [.forwarded_body.messages[].role]' "$f"
   jq -r '.forwarded_body.messages[1].content' "$f" | head -5
   ```

   With `GATEWAY_FOLD_SYSTEM=0 docker compose up`, those requests get the original `500`.

6. The unit tests pass: `pnpm test`.

7. The container is locked down. Expect `node`, `true`, `[ALL]` and a binding to `127.0.0.1` only, then `Read-only file system`, a `CapEff` of all zeros, and a listener on `127.0.0.1:9930` only.

   ```sh
   docker inspect ltd-gateway --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{json .HostConfig.PortBindings}}'
   docker exec ltd-gateway sh -c 'touch /probe; grep CapEff /proc/self/status'
   lsof -nP -iTCP:9930 -sTCP:LISTEN
   ```
