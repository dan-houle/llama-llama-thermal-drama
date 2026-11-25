# gateway

A logging proxy between Claude Code and `llama-server`. It accepts only the Messages requests Claude Code sends, checks each against a schema, and adds `llama-server`'s key.

```
Claude Code (Docker) ──► ltd-gateway:4283/anthropic (Docker) ──► llama-server 127.0.0.1:5262 (Mac)
```

Responses stream through as they arrive. Request bodies are re-encoded as JSON, changed only by the system message rewrite. It's a Hono app on Node's `http` server, with TypeBox schemas and the repo's logger, [`ltd-logger`](../logger/README.md).

## Run

From the repo root, `docker compose up` runs it with its log on the console. It needs `UPSTREAM_API_KEY` in `gateway/.env`, copied from `~/.config/ltd/llama-api-key`. Each start rebuilds the image, which needs Docker Hub, and npm when the dependencies or base image change.

## Configuration

Environment variables override the defaults in `src/config/defaults.ts`, and are checked against `src/config/ConfigSchema.ts` at startup. The first invalid one stops the gateway with an error that names it but not its value. An empty variable is invalid, not unset.

| Variable                          | Default                                  | What it does                                                                    |
| --------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------- |
| `GATEWAY_HOST`                    | `127.0.0.1`                              | The address to listen on                                                        |
| `GATEWAY_PORT`                    | `4283`                                   | The port to listen on                                                           |
| `GATEWAY_CLIENT_TOKEN`            | `ltd-sandbox-placeholder`                | The token clients must send: letters, digits and `._~+/-`, then any `=`         |
| `UPSTREAM_HOST`                   | `127.0.0.1`                              | `llama-server`'s host                                                           |
| `UPSTREAM_PORT`                   | `5262`                                   | `llama-server`'s port                                                           |
| `UPSTREAM_API_KEY`                | none: required                           | `llama-server`'s key                                                            |
| `GATEWAY_MAX_BODY_MB`             | `16`                                     | The largest request body, in MiB, from 1 to 100; a bigger one gets `413`        |
| `GATEWAY_REWRITE_SYSTEM_MESSAGES` | `1`                                      | `0` turns the system message rewrite off                                        |
| `GATEWAY_LOG_LEVEL`               | `info`                                   | The lowest level logged: `trace`, `debug`, `info`, `warn`, `error`, `fatal`     |
| `GATEWAY_LOG_FILE`                | `logs/gateway/gateway.jsonl` in the repo | The log file, created if missing; a relative path is from the working directory |

`pnpm start` and compose both read `gateway/.env`; copy [`.env.example`](.env.example), which lists each setting at its default. Under compose, `compose.yaml` sets `GATEWAY_HOST`, `GATEWAY_PORT`, `UPSTREAM_HOST`, `GATEWAY_CLIENT_TOKEN` and `GATEWAY_LOG_FILE`, which win over the file, and the shell doesn't count, so set `GATEWAY_LOG_LEVEL` in the file. Under `pnpm start`, the shell wins over the file. The gateway's guard publishes the port on `127.0.0.1:4283` only.

## The container

The image holds the compiled JavaScript, `package.json` and the runtime dependencies, installed from `pnpm-lock.yaml` in a build stage. `Dockerfile.dockerignore` sends the build only what it copies, so tests, mocks and `gateway/.env` stay out.

`compose.yaml` runs it as `node` (uid 1000) with no capabilities, `no-new-privileges`, a read-only root filesystem, and limits of 1 CPU, 1 GB and 256 processes. It mounts `logs/gateway/` read-write for `GATEWAY_LOG_FILE`, so the repo must be shared with Docker Desktop. The key is in the container's environment, where `docker inspect` and any process in the container can read it: it stops web pages, not local processes.

`llama-server` runs on the Mac for the Metal GPU, and the gateway reaches it at `host.docker.internal`. The gateway runs in the network namespace of its guard, `ltd-gateway-guard`, which holds the published port, the name `ltd-gateway` and two networks: `ltd-gateway-llama`, its way out, and `ltd-agent-gateway`, shared only with the agent. It shares no network with the egress proxy.

The guard's rules, in [`guard/gateway.sh`](../guard/gateway.sh), let the gateway connect only to `llama-server`'s port; DNS is refused, and `host.docker.internal` resolves from `/etc/hosts`. The guard's `LLAMA_SERVER_PORT` in `compose.yaml` must match `UPSTREAM_PORT`, or every request gets `502`. The gateway has no capabilities, so it can't change the rules. `docker compose restart gateway-guard` restarts the gateway too; a guard restarted or recreated any other way leaves the gateway without a network until `docker compose up -d --force-recreate gateway`.

## Access control

The agent holds a fixed placeholder, `ltd-sandbox-placeholder`, in place of `llama-server`'s key. A request is checked in this order:

| The request needs                                                               | Otherwise                                                        | Checked by                                                                                     |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A `Host` of `ltd-gateway`, `127.0.0.1` or `localhost`, on any port              | `404`                                                            | `src/core/request/isKnownHost.ts`                                                              |
| `POST` to `/anthropic/v1/messages` or a path under it                           | `404`                                                            | Hono's router                                                                                  |
| The placeholder, as `Authorization: Bearer <placeholder>`                       | `401`, or `400` for an `Authorization` that isn't a bearer token | Hono's `bearerAuth()`                                                                          |
| `Content-Type: application/json`                                                | `415`                                                            | `src/core/request/isJsonContentType.ts`                                                        |
| A body up to `GATEWAY_MAX_BODY_MB`                                              | `413`                                                            | `src/handlers/limitBodySize.ts`, with Hono's `bodyLimit()` for a body without `Content-Length` |
| Query and headers the schemas accept, including `anthropic-version: 2023-06-01` | `400`                                                            | `src/handlers/validateQuery.ts` and `validateHeaders.ts`, with `src/core/anthropic/schemas/`   |
| `POST` to `/anthropic/v1/messages` or `/anthropic/v1/messages/count_tokens`     | `404`                                                            | Hono's router                                                                                  |
| A body that's JSON                                                              | `400`                                                            | Hono's `validator()`                                                                           |
| A body its route's schema accepts                                               | `400`                                                            | `src/handlers/validateBody.ts`, with `src/core/anthropic/schemas/`                             |

Any other method, a preflight included, or a path outside `/anthropic/v1/messages`, gets `404` whatever its token; a `POST` under it that no route matches gets `404` after the header checks. `.` and `..` segments and percent-encoding are resolved before routing, and each route forwards to its own fixed path. The host and token are checked from the headers, before the body is read, and an unknown host gets the same `404` as an unknown path. Repeated headers arrive joined with `, `, so a repeated `Host` gets `404` and a repeated token `400`.

A body over the limit is refused from its `Content-Length` before any of it is read, or as it's read when it has none.

The schemas accept only what Claude Code sends: at most `?beta=true` as the query, and no body field a schema doesn't name, except inside tool inputs and their schemas. So a body can't set `llama-server`'s own request fields, such as sampling settings or `chat_template_kwargs`.

A request that passes goes to `llama-server` at the same path, without the query, with only `host`, `authorization` (the real key), `content-type` and `content-length`; no client header goes upstream. `host` is always `localhost` with the port, since `llama-server` refuses other names, such as `host.docker.internal`, to stop DNS rebinding. The response streams back with `llama-server`'s status and only its `content-type`. Its errors reach the client as they are, except a `401` or `403`, meaning `llama-server` refused the gateway's key or `host`, which becomes `502`; `llama-server`'s log has the reason. A request `llama-server` doesn't answer, as when it isn't running, also gets `502`, saying only `upstream didn't answer the gateway's request`, and the gateway logs the error. If the client leaves, the request to `llama-server` is dropped, so it stops reading a prompt nobody is waiting for. SIGTERM or SIGINT stops the gateway at once, cutting off open responses and their requests to `llama-server`.

Nothing else is reachable, `/slots` and `/health` included. The placeholder isn't secret, so anything on the Mac or in a container can send it. Websites can't: a cross-origin page must send it in a header, which needs a preflight, and the preflight, an `OPTIONS`, gets `404`. The bodies a page can send without a preflight, `text/plain`, form or multipart, get `401`, or `415` with the token. A DNS rebinding page needs no preflight, but sends its own domain as `Host`, which gets `404`, unless that domain is `ltd-gateway` ([#51](https://github.com/dan-houle/llama-llama-thermal-drama/issues/51)). The unit tests send both kinds of request; the attacks themselves are untested. `llama-server` runs with `--offline` and no vision projector, so nothing in a body can make it fetch.

## The system message rewrite

Claude Code doesn't recognize the model, so it sends some reminders, starting with the environment details, as `role: "system"` entries inside `messages`. Qwen's templates accept a system message only at the start, so `llama-server` answers `500` and Claude Code retries until it gives up.

On both routes, `src/core/anthropic/rewriteAnthropicSystemMessages.ts` turns each such entry into a `role: "user"` message in the same position, wrapped in `<system-reminder>` tags unless it already is. Nothing moves, so earlier history renders the same and the prompt cache stays valid. Merging it into the previous user message would put it ahead of that message's tool results, since `llama-server` renders text first.

## Logs

The gateway logs at `GATEWAY_LOG_LEVEL` and above: JSON lines to `GATEWAY_LOG_FILE`, with request bodies at `trace`, and text to the console. By default `pnpm start` and the container append to the same file, `logs/gateway/gateway.jsonl`, which is never rotated. Each of a request's lines carries its `reqId`, a UUIDv7. A request logs:

| Level            | `msg`                                               | Fields                                                                                     |
| ---------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `info`           | `incoming request`                                  | `req`: method, URL, `Host` and the client's address                                        |
| `debug`          | `client request`                                    | `clientRequestHeaders`: Claude Code's headers, and whether a token or `x-api-key` was sent |
| `trace`          | `client request body`                               | `clientRequestBody`, before the schema check                                               |
| `debug`          | `upstream request`                                  | The path, bytes sent, model, and counts of messages and rewritten messages                 |
| `trace`          | `upstream request body`                             | `upstreamRequestBody`, when the rewrite changed it                                         |
| `info` or `warn` | `upstream request completed`, `aborted` or `failed` | `upstreamStatus`, `upstreamFirstByteTime` and `upstreamResponseTime`, in ms                |
| `info`           | `request completed`, or `client left`               | `res.statusCode` and `responseTime`, in ms, until the response has been sent               |

`info`, the default, logs no headers or bodies. `debug` adds Claude Code's headers, including its request class (`x-claude-code-request-class`, such as `main` or `subagent`), and `trace` adds whole request bodies, your code and prompts included. Responses are never logged.

A refused request logs its reason at `info`, naming the fields that failed but not their values; a `5xx` logs at `error`. An unknown host or path logs only `request completed`, with `404`. A request `@hono/node-server` can't turn into a web request, such as one with an invalid `Host`, gets `400` before it reaches the app and logs only `request refused before routing`, at `info` and with no `reqId`. If the app fails to answer at all, as when its error handler throws, the request gets `500` and logs `request failed` at `error`, also with no `reqId`.

An upstream request logs at `warn` when it failed or got an error status. `request completed` comes once the whole response has been sent, so for a streamed response it follows `upstream request completed`. A response that ends before it has all been sent logs `client left`, with no status. When the client leaves, as Claude Code does when interrupted, the gateway also logs `upstream request aborted` at `info`, and `llama-server` stops generating. When `llama-server` cuts a streamed response off, the client's connection is reset, the gateway logs `upstream request failed` at `warn` and then `client left`, and `@hono/node-server` writes the stack to stderr.

Outside requests, it logs `listening`, with the host and port, and `stopping`, with the signal and `openConnections`, the connections it cut off, both at `info`. It writes every line before exiting, but an open request ends with it and logs nothing more. An invalid configuration, or a `GATEWAY_LOG_FILE` it can't open, stops it before the logger exists, with a line on stderr that starts `ltd-gateway:` and names the variable.

A line that can't be written, such as on a full disk or a closed stdout, crashes the gateway with Node's error on stderr. While more than four times `GATEWAY_MAX_BODY_MB` is waiting to be written to the console or the file (64 MiB by default, room for two of the largest requests at `trace`), such as when Docker stops reading stdout, a new request gets `500` with the error on stderr and no log line, and a request already open crashes the gateway when it ends. A crash cuts off open responses and loses the lines not yet written; restart the gateway once the log can be written.

Each line of the file is JSON in pino's layout: `level` as a number, from `10` for trace to `60` for fatal, then `time`, `reqId`, the line's fields and `msg`. Each console line has the time, level and `msg`, then each string, number or boolean field as `key=value`, with control characters escaped. So `req`, `res`, headers, bodies and errors are in the file only. Under compose, Docker's logs keep the console lines.

Any key named `authorization`, `x-api-key` or `UPSTREAM_API_KEY`, at any depth, is logged as `[Redacted]`, in request bodies too. That's a safety net: the gateway logs no credential itself. Everything else is logged as sent, including your code and prompts at `trace`, which is why `logs/` is gitignored.

## Code

The code is in layers, each importing only from those before it, as [`docs/typescript.md`](../docs/typescript.md) describes:

- `src/core/` has no Hono, I/O or logging: the host and content type checks, the schemas, the system message rewrite, and building the request for `llama-server`.
- `src/upstream/sendUpstreamRequest.ts` sends that request and returns `llama-server`'s answer, its body still arriving, or a refusal, a failure or the client having left. It logs the outcome when the response closes.
- `src/handlers/` has the middleware, which answers `404`, `415`, `413` and `400` from the core's checks and schemas, the error handler, and `forwardAnthropicRequest`, which forwards a checked request and answers with `llama-server`'s response.
- `src/app/buildApp.ts` builds the app without listening, so tests send it requests with `app.request()`. It mounts the routes from `buildAnthropicMessagesRoutes.ts` at `/anthropic/v1/messages`.
- `src/log/Logger.mock.ts`, outside the layers, is the logger stand-in unit tests pass.

`src/main.ts` reads the configuration, builds the logger and the app, and serves the app on Node's `http` server through `@hono/node-server`, with Node's default timeouts.

No test opens a connection: tests outside `src/core/` replace the modules below them with `mock.module`. So nothing automated shows that a client leaving drops the request to `llama-server`, that `request completed` waits for the whole response, or that stopping the gateway cuts off open responses; Verify step 4 checks the last two by hand.

The gateway uses these parts of `hono`: its router, with `app.use()`, `app.route()` and `app.onError()`; `validator()`; `bearerAuth()`; `bodyLimit()`; and `HTTPException`. From `@hono/node-server` it uses `getRequestListener()`, `RequestError` and `getConnInfo()`. An advisory about another part, such as JSX, `serveStatic`, cookies, JWT, CORS or another runtime's adapter, doesn't reach the gateway.

Dependabot alerts cover the versions in `pnpm-lock.yaml`. GitHub reads the lockfile only while it's one YAML document, so no `package.json` sets `packageManager`, which makes pnpm write two. Update for an alert about a part listed above once the fixed version is 3 days old, the age `pnpm-workspace.yaml` requires. Review an update with `npm diff --diff=hono@<old> --diff=hono@<new>`, likewise for `@hono/node-server`, starting with the listed parts' files under `dist/`, then run the checks and Verify.

## Development

From the repo root, with [mise](https://mise.jdx.dev) installed for the Node and pnpm versions in `mise.toml`:

```sh
mise install
pnpm install --filter '!ltd-agent' --filter '!ltd-codex'
pnpm check          # type check
pnpm test
pnpm lint
pnpm format         # or pnpm format:check
pnpm build          # compiles to dist/, as the image does
pnpm check-all      # format:check, check, lint, and test in sequence
```

`pnpm --filter ltd-gateway start` runs it without Docker, on `127.0.0.1:4283`, reading the same `gateway/.env`. To run it beside the container, which uses that port too, set another port in the shell: `GATEWAY_PORT=4284 pnpm --filter ltd-gateway start`. The scripts in `requests/` send it requests shaped like Claude Code's, on another port if given one. To run Claude Code through it, set `ANTHROPIC_BASE_URL=http://localhost:4283/anthropic`, with its port, and `ANTHROPIC_AUTH_TOKEN=ltd-sandbox-placeholder`.

## Verify

Run from the repo root with the server up and the gateway started by `docker compose up`, with `GATEWAY_LOG_LEVEL=trace` in `gateway/.env` for steps 3 and 5:

```sh
auth="Authorization: Bearer ltd-sandbox-placeholder"
version="anthropic-version: 2023-06-01"
tokens() { curl -s -o /dev/null -w '%{http_code}\n' localhost:4283/anthropic/v1/messages/count_tokens -H "$version" -H 'content-type: application/json' -d '{"model":"m","messages":[{"role":"user","content":"hi"}]}' "$@"; }
```

1. Traffic passes with the placeholder. Expect `ok` from the server, then `200` through the gateway.

   ```sh
   curl -s localhost:5262/health; echo
   tokens -H "$auth"
   ```

2. Access control and the body limit refuse the rest. Expect `401` with no token, `401` with the real key, `404` for two other paths, `404` for another `Host`, and `413` for a body over the limit.

   ```sh
   tokens
   tokens -H "Authorization: Bearer $(cat ~/.config/ltd/llama-api-key)"
   curl -s -o /dev/null -w '%{http_code}\n' localhost:4283/health
   curl -s -o /dev/null -w '%{http_code}\n' localhost:4283/anthropic/slots -H "$auth"
   tokens -H "$auth" -H 'Host: evil.example'
   head -c 17000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' localhost:4283/anthropic/v1/messages -H "$auth" -H "$version" -H 'content-type: application/json' --data-binary @-
   ```

3. Bodies reach the file but not Docker's logs, and the key reaches neither. Expect `200`, a count of at least `1`, then `0` three times.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' localhost:4283/anthropic/v1/messages/count_tokens -H "$auth" -H "$version" -H 'content-type: application/json' -d '{"model":"m","messages":[{"role":"user","content":"verify-marker"}]}'
   grep -c verify-marker logs/gateway/gateway.jsonl
   docker logs ltd-gateway 2>&1 | grep -c verify-marker
   grep -c "$(cat ~/.config/ltd/llama-api-key)" logs/gateway/gateway.jsonl
   docker logs ltd-gateway 2>&1 | grep -c "$(cat ~/.config/ltd/llama-api-key)"
   ```

4. Claude Code goes through the gateway. Start a session (`agent/sandbox.sh`), send one message, then run `/compact`, so each kind of request Claude Code sends meets the schemas. None should get `400`, except perhaps a `count_tokens` right after the compaction ([#55](https://github.com/dan-houle/llama-llama-thermal-drama/issues/55)). Each request logs `incoming request`, `request completed` and `upstream request completed`, on the console and in `gateway.jsonl`. Stop the gateway with Ctrl-C while a response is streaming: the console shows `stopping` with `openConnections` of at least `1`, and that request logs nothing more.

5. The system message rewrite works. The first `main` request shows `1` rewritten message and status `200`, and its roles go from `["user","system"]` as sent to `["user","user"]` as forwarded.

   ```sh
   id=$(jq -r 'select(.msg == "client request" and .clientRequestHeaders["x-claude-code-request-class"] == "main") | .reqId' logs/gateway/gateway.jsonl | head -1)
   jq -c --arg id "$id" 'select(.reqId == $id) | select(.msg == "upstream request").rewrittenMessages, select(.msg == "upstream request completed").upstreamStatus' logs/gateway/gateway.jsonl
   jq -c --arg id "$id" 'select(.reqId == $id) | (.clientRequestBody // .upstreamRequestBody // empty) | [.messages[].role]' logs/gateway/gateway.jsonl
   jq -r --arg id "$id" 'select(.reqId == $id) | .upstreamRequestBody // empty | .messages[1].content' logs/gateway/gateway.jsonl | head -5
   ```

   With `GATEWAY_REWRITE_SYSTEM_MESSAGES=0`, those requests get the original `500`.

6. The unit tests pass: `pnpm test`.

7. The container is locked down. Expect `node`, `true`, `[ALL]` and `container:` with the guard's ID, then that ID, `[CAP_NET_ADMIN]` and a binding to `127.0.0.1` only, then `Read-only file system`, a `CapEff` of all zeros, and a listener on `127.0.0.1:4283` only. `egress/README.md`'s Verify checks what the guard's rules let through.

   ```sh
   docker inspect ltd-gateway --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{.HostConfig.NetworkMode}}'
   docker inspect ltd-gateway-guard --format '{{.Id}} {{.HostConfig.CapAdd}} {{json .HostConfig.PortBindings}}'
   docker exec ltd-gateway sh -c 'touch /probe; grep CapEff /proc/self/status'
   lsof -nP -iTCP:4283 -sTCP:LISTEN
   ```
