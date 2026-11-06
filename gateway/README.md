# gateway

A logging proxy between Claude Code and `llama-server`: every request and response is on record.

```
Claude Code (Docker) ──► ltd-gateway:9930 (Docker) ──► llama-server 127.0.0.1:9931 (Mac)
```

Responses stream through as they arrive. The gateway holds `llama-server`'s key and forwards only what its gate allows, unchanged except for the fold rule. No npm dependencies: Node 24 runs the TypeScript directly.

## Run

Start `model/serve.sh`, then, from the repo root:

```sh
docker compose up
```

It runs in the foreground with one console line per request, and Ctrl-C stops it. The first start builds the `ltd-gateway` image. Each start checks Docker Hub for a newer `node:24-trixie-slim`, so starting needs Docker Hub, as launching the agent does.

`GATEWAY_PORT` sets the port published on the Mac's loopback (default 9930) and `UPSTREAM_PORT` sets `llama-server`'s port (default 9931); `agent/managed-settings.json` points Claude Code at 9930. `GATEWAY_FOLD_SYSTEM=0` turns the fold rule off.

## The container

`Dockerfile` builds the image from `node:24-trixie-slim` and the gateway's own files, and `compose.yaml` in the repo root runs it. It runs as the non-root `node` user (uid 1000) with no capabilities, `no-new-privileges`, no setuid or setgid programs, a read-only root filesystem, and limits of 1 CPU, 1 GB and 256 processes. It mounts `logs/gateway/` read-write and the key file read-only, so this repo and `~/.config/ltd` have to be in folders shared with Docker Desktop; if the key file is missing, the container doesn't start. It's published on `127.0.0.1` only.

`llama-server` stays on the Mac, since containers there can't use the Metal GPU. The gateway reaches it at `host.docker.internal`, which Docker Desktop routes to the Mac's `127.0.0.1`. It's on two networks: `ltd-bridge` for that route and its published port, and `ltd-internal`, the only network the agent is on.

## The gate

The agent holds a fixed placeholder, `ltd-sandbox-placeholder`, rather than `llama-server`'s key, which only this container has. `gate.ts` decides what goes upstream, in this order:

| The request needs                                                                     | Otherwise |
| ------------------------------------------------------------------------------------- | --------- |
| A `Host` of `ltd-gateway`, `127.0.0.1` or `localhost`, on any port                    | `403`     |
| `POST` to `/v1/messages` or `/v1/messages/count_tokens`, with or without `?beta=true` | `404`     |
| The placeholder, as `Authorization: Bearer <placeholder>` or `x-api-key`              | `401`     |

A request that passes has its token replaced by the real key. Everything else, including `/slots` and `/health`, stays out of reach. The placeholder isn't a secret, so the `Host` check is what keeps websites out: a page using DNS rebinding reaches the published port under its own domain, and the browser sends that domain here. A browser's cross-origin preflight is an `OPTIONS`, which gets `404`.

## The fold rule

Claude Code doesn't recognize the model, so it sends some reminders, starting with the environment details on the first request, as `role: "system"` entries inside `messages`. Qwen's templates accept a system message only at the start, so `llama-server` answers `500` ("System message must be at the beginning") and Claude Code retries until it gives up.

On `POST /v1/messages` and `/v1/messages/count_tokens`, `fold-system.ts` turns each such entry into a `role: "user"` message in the same position, wrapped in `<system-reminder>` tags unless it already is. Nothing moves, so earlier history renders the same on every request and the prompt cache stays valid. It doesn't append to the previous user message because `llama-server` renders a message's text before its tool results, which would put the reminder ahead of the output it followed. A body whose `messages` isn't an array of objects with a `role`, or an entry whose content is neither text nor blocks, passes through unchanged.

## Logs

Each run writes to `logs/gateway/<timestamp>/`, named in UTC like `llama-server`'s (the startup line shows it as `/app/logs/gateway/<timestamp>`, its path in the container), created with the first request, one JSON file per request: `<seq>-<class>.json`, e.g. `0007-main.json`. The class is Claude Code's `x-claude-code-request-class` header (`main`, `subagent`, `compaction`, or `auxiliary` for side requests), turned on by `CLAUDE_CODE_GATEWAY_HINT_HEADERS=1`; requests without it get `none`. It's sanitized and cut at 40 characters for the file name.

Each file holds:

- `seq`, `started_at`, `timings_ms` (`headers`, `first_byte`, `end`)
- `request`: method, path, headers, and body as sent (parsed when JSON)
- `folded` and `forwarded_body`, only when the fold rule changed the request: the converted indexes and the body actually forwarded
- `response`: status, headers, and raw body (for a stream, the event stream as received)
- `refused`, only when the gate refused the request; `response` then holds its answer
- `error`, if the upstream was unreachable or the client left early

`authorization`, `x-api-key`, `proxy-authorization` and `cookie` are logged as `<redacted>`. Everything else is logged as sent, including your code and prompts, which is why `logs/` is gitignored. The console prints one line per request, e.g. `0007 main POST /v1/messages 200 1.8s folded=1`.

## Development

From the repo root, with [pnpm](https://pnpm.io/installation) installed:

```sh
pnpm install --filter '!ltd-agent'
pnpm check   # tsc, type check only
pnpm test    # node --test
```

`tsconfig.json` sets `erasableSyntaxOnly`, so `tsc` rejects syntax Node can't strip, such as `enum`.

`pnpm --filter ltd-gateway start` runs the gateway on the Mac without Docker. It takes the same variables, where `GATEWAY_PORT` is the port it listens on, plus `GATEWAY_HOST` and `UPSTREAM_HOST` (both default to `127.0.0.1`) and `GATEWAY_KEY_FILE` (default `~/.config/ltd/llama-api-key`). `GATEWAY_CLIENT_TOKEN` is required, as the token clients must send.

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
