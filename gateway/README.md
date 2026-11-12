# gateway

A logging proxy between Claude Code and `llama-server`: it accepts only the Messages requests Claude Code sends, checks each against a schema, adds `llama-server`'s key, and logs each request.

```
Claude Code (Docker) ──► ltd-gateway:9930/anthropic (Docker) ──► llama-server 127.0.0.1:9931 (Mac)
```

Responses stream through as they arrive. Request bodies go through re-encoded as JSON, with the system message rewrite as the only change. It's a Fastify app, with TypeBox for its schemas, and pino for logging.

## Run

`docker compose up`, from the repo root, runs it with its log on the console. It needs `UPSTREAM_API_KEY`, `llama-server`'s key, copied from `~/.config/ltd/llama-api-key` into `gateway/.env`. Each start rebuilds the image, which needs Docker Hub, and npm when the dependencies or base image change.

## Configuration

Environment variables override the defaults in `src/config/defaults.ts`. `src/config/resolveConfig.ts` checks them against `src/config/ConfigSchema.ts` at startup: the first invalid one stops the gateway, with an error that names it but not its value. An empty variable is invalid, not unset.

| Variable                          | Default                                  | What it does                                                                    |
| --------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------- |
| `GATEWAY_HOST`                    | `127.0.0.1`                              | The address to listen on                                                        |
| `GATEWAY_PORT`                    | `9930`                                   | The port to listen on                                                           |
| `GATEWAY_CLIENT_TOKEN`            | `ltd-sandbox-placeholder`                | The token clients must send                                                     |
| `UPSTREAM_HOST`                   | `127.0.0.1`                              | `llama-server`'s host                                                           |
| `UPSTREAM_PORT`                   | `9931`                                   | `llama-server`'s port                                                           |
| `UPSTREAM_API_KEY`                | none: required                           | `llama-server`'s key                                                            |
| `GATEWAY_MAX_BODY_MB`             | `16`                                     | The largest request body, in MiB, from 1 to 100; a bigger one gets `413`        |
| `GATEWAY_REWRITE_SYSTEM_MESSAGES` | `1`                                      | `0` turns the system message rewrite off                                        |
| `GATEWAY_LOG_LEVEL`               | `info`                                   | The lowest level logged: `trace`, `debug`, `info`, `warn`, `error`, `fatal`     |
| `GATEWAY_LOG_FILE`                | `logs/gateway/gateway.jsonl` in the repo | The log file, created if missing; a relative path is from the working directory |

`pnpm start` and compose both read `gateway/.env`: copy [`.env.example`](.env.example), which lists each setting at its default. In the container, `compose.yaml` sets `GATEWAY_HOST`, `GATEWAY_PORT`, `UPSTREAM_HOST`, `GATEWAY_CLIENT_TOKEN` and `GATEWAY_LOG_FILE`, which win over the file, and publishes the port on `127.0.0.1:9930` only. Under `pnpm start`, a variable set in the shell wins over the file. Under compose the shell doesn't count, so `GATEWAY_LOG_LEVEL=trace docker compose up` changes nothing: set it in the file.

## The container

The image holds the compiled JavaScript, `package.json` and the runtime dependencies, built in a stage that installs everything from `pnpm-lock.yaml`. `Dockerfile.dockerignore` sends the build only what it copies, so the tests, the mocks and `gateway/.env` stay out.

`compose.yaml` runs it as `node` (uid 1000) with no capabilities, `no-new-privileges`, a read-only root filesystem, and limits of 1 CPU, 1 GB and 256 processes. It mounts `logs/gateway/` read-write and sets `GATEWAY_LOG_FILE` inside it, so this repo must be shared with Docker Desktop. The key is in the container's environment, where `docker inspect` and any process in the container can read it: it's there to stop web pages, not local processes. Without it the gateway doesn't start.

`llama-server` runs on the Mac for the Metal GPU, and the gateway reaches it at `host.docker.internal`. The gateway is on `ltd-bridge`, for that route and its published port, and on `ltd-internal`, the agent's only network.

## Access control

The agent holds a fixed placeholder, `ltd-sandbox-placeholder`, instead of `llama-server`'s key. A request is checked in this order:

| The request needs                                                                             | Otherwise | Checked by                               |
| --------------------------------------------------------------------------------------------- | --------- | ---------------------------------------- |
| A `Host` of `ltd-gateway`, `127.0.0.1` or `localhost`, on any port                            | `404`     | `src/guards/rejectUnknownHosts.ts`       |
| `POST` to `/anthropic/v1/messages` or `/anthropic/v1/messages/count_tokens`                   | `404`     | Fastify's router                         |
| The placeholder, as `Authorization: Bearer <placeholder>`                                     | `401`     | `src/guards/rejectWithoutClientToken.ts` |
| `Content-Type: application/json`                                                              | `415`     | Fastify                                  |
| A body up to `GATEWAY_MAX_BODY_MB`                                                            | `413`     | Fastify                                  |
| Headers, query and body its route's schema accepts, including `anthropic-version: 2023-06-01` | `400`     | Fastify, with `src/anthropic/schemas/`   |

The host and the token are checked from the headers alone, before the body is read, and an unknown host gets the same `404` as an unknown path. A body over the limit is refused from its `Content-Length`, or as it's read when it has none; over a real connection curl still gets the `413` rather than a reset (checked 2026-11-11 at 17 and 50 MB, and chunked). The schemas accept only what Claude Code sends: at most `?beta=true` as the query, and in the body, no field a schema doesn't name, except inside a tool's input schema. So a body can't carry `llama-server`'s own request fields, such as sampling settings or `chat_template_kwargs`.

A request that passes goes to `llama-server` at the same path, without the query, re-encoded as JSON with only `authorization` (the real key), `content-type` and `content-length`: no client header goes upstream. The response comes back as it arrives, with `llama-server`'s status and only its `content-type` header. Its errors go to the client as they are, except a `401` or `403`, which means the gateway's key was refused and gets `502`, as does a failed connection. If the client leaves, the request to `llama-server` is dropped, so it stops reading a prompt nobody is waiting for. Stopping the gateway with SIGTERM or SIGINT ends open responses before it exits.

Nothing else is reachable, `/slots` and `/health` included. The placeholder isn't secret, so anything on the Mac or in a container can send it. Websites can't: a cross-origin page must send it in a header, which needs a preflight, and the preflight, an `OPTIONS`, gets `404`. The bodies a page can send without a preflight, `text/plain`, form or multipart, get `401`, or `415` with the token. A page using DNS rebinding needs no preflight, but sends its own domain as `Host`, which gets `404`, unless that domain is `ltd-gateway` (`docs/backlog.md`). The unit tests send both; the attacks themselves are untested. `llama-server` runs with `--offline` and no vision projector, so nothing in a body can make it fetch.

## The system message rewrite

Claude Code doesn't recognize the model, so it sends some reminders, starting with the environment details, as `role: "system"` entries inside `messages`. Qwen's templates accept a system message only at the start, so `llama-server` answers `500` and Claude Code retries until it gives up.

On both routes, `src/anthropic/rewriteAnthropicSystemMessages.ts` turns each such entry into a `role: "user"` message in the same position, wrapped in `<system-reminder>` tags unless it already is. Nothing moves, so earlier history renders the same and the prompt cache stays valid. Appending to the previous user message instead would put the reminder ahead of that message's tool results, since `llama-server` renders text first.

## Logs

The gateway logs through Fastify's pino logger at `GATEWAY_LOG_LEVEL` and above, as JSON lines to `GATEWAY_LOG_FILE` and to the console, request bodies included at `trace`. By default `pnpm start` and the container write to the same file, `logs/gateway/gateway.jsonl`, which is appended to and never rotated. Each line of a request carries its `reqId`, a UUIDv7, which is how a request's lines are found together. A request logs:

| Level            | `msg`                                                | Fields                                                                                     |
| ---------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `info`           | `incoming request`                                   | `req`: method, URL, `Host` and the client's address                                        |
| `debug`          | `client request`                                     | `clientRequestHeaders`: Claude Code's headers, and whether a token or `x-api-key` was sent |
| `trace`          | `client request body`                                | `clientRequestBody`, before the schema check                                               |
| `debug`          | `upstream request`                                   | The path, bytes sent, model, and counts of messages and rewritten messages                 |
| `trace`          | `upstream request body`                              | `upstreamRequestBody`, when the rewrite changed it                                         |
| `info`           | `request completed`                                  | `res.statusCode` and `responseTime`, in ms                                                 |
| `info` or `warn` | `upstream request completed`, `aborted` or `errored` | `upstreamStatus`, `upstreamFirstByteTime` and `upstreamResponseTime`, in ms                |

So `info`, the default, keeps each request's method, URL, status and timings, with no headers or bodies. `debug` adds Claude Code's headers, among them its request class (`x-claude-code-request-class`: `main`, `subagent`, `compaction`, `auxiliary` and so on), and `trace` adds whole request bodies, your code and prompts included. Responses aren't logged at any level. An upstream request is a warning when it failed or got an error status. Fastify logs a refused request's error at `info`, naming the fields that failed but never their values, a `5xx` at `error`, and an unknown host or path as `Route POST:<url> not found`. A client that leaves mid-response, as Claude Code does when interrupted, logs Fastify's `stream closed prematurely` and `upstream request aborted`, both at `info`, and `llama-server` stops generating. The gateway's own lines are `Server listening at <address>`, once per network interface when the host is `0.0.0.0`, and `stopping`, with the signal, all at `info`. An invalid configuration stops it before the logger exists, with the error on stderr.

Each line of the file is pino's JSON: `level` as a number (`10` trace, `20` debug, `30` info, `40` warn, `50` error, `60` fatal), `time`, `msg` and `reqId`, then the line's fields. Under compose, Docker's own logs keep the console's copy, request bodies included.

pino redacts `authorization` and `x-api-key` at the top of a line and under `headers` and `req.headers`, and `UPSTREAM_API_KEY` at the top and under `config`. That's a safety net: the gateway logs no credential itself, and only those exact paths are caught. Everything else is logged as sent, including your code and prompts at `trace`, which is why `logs/` is gitignored.

## Code

`src/main.ts` reads the configuration, builds the logger's options and the app, and listens. `src/buildApp.ts` builds the Fastify app without listening, so tests can inject requests: it adds the host check and registers `src/anthropic/anthropicRoutes.ts` under `/anthropic`. Each route checks the token, logs the body, has Fastify check the request against its schema, rewrites system messages, and hands the request to `src/upstream/sendUpstreamRequest.ts`, which streams `llama-server`'s response back and logs the outcome.

The conventions are in [`docs/typescript.md`](../docs/typescript.md). No test opens a connection: the tests of the app, the routes and the upstream code replace the modules below them with `mock.module`, and a test that checks the log gives the logger a stream that collects its lines. So nothing automated shows that a client leaving drops the request to `llama-server`, or that stopping the gateway ends open responses; Verify step 4 checks the second by hand.

## Development

From the repo root, with [mise](https://mise.jdx.dev) installed for the Node and pnpm versions in `mise.toml`:

```sh
mise install
pnpm install --filter '!ltd-agent'
pnpm check          # type check
pnpm test
pnpm lint
pnpm format         # or pnpm format:check
pnpm build          # compiles to dist/, as the image does
```

`pnpm --filter ltd-gateway start` runs it without Docker, on `127.0.0.1:9930`, reading the same `gateway/.env`. That's the container's port too, so to run both, move this one from the shell, which wins over the file here: `GATEWAY_PORT=9929 pnpm --filter ltd-gateway start`. The scripts in `requests/` send it requests shaped like Claude Code's, on another port if given one. To run Claude Code through it, set `ANTHROPIC_BASE_URL=http://localhost:9930/anthropic`, with the port it's on, and `ANTHROPIC_AUTH_TOKEN=ltd-sandbox-placeholder`.

## Verify

Run from the repo root with the server up and the gateway started by `docker compose up` with `GATEWAY_LOG_LEVEL=trace` in `gateway/.env`, since steps 3 and 5 read bodies:

```sh
auth="Authorization: Bearer ltd-sandbox-placeholder"
version="anthropic-version: 2023-06-01"
tokens() { curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/anthropic/v1/messages/count_tokens -H "$version" -H 'content-type: application/json' -d '{"model":"m","messages":[{"role":"user","content":"hi"}]}' "$@"; }
```

1. Traffic passes with the placeholder. Expect `ok` from the server, then `200` through the gateway.

   ```sh
   curl -s localhost:9931/health; echo
   tokens -H "$auth"
   ```

2. Access control and the body limit refuse the rest. Expect `401` with no token, `401` with the real key, `404` for two other paths, `404` for another `Host`, and `413` for a body over the limit.

   ```sh
   tokens
   tokens -H "Authorization: Bearer $(cat ~/.config/ltd/llama-api-key)"
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/health
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/anthropic/slots -H "$auth"
   tokens -H "$auth" -H 'Host: evil.example'
   head -c 17000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/anthropic/v1/messages -H "$auth" -H "$version" -H 'content-type: application/json' --data-binary @-
   ```

3. Bodies reach the file and Docker's logs, and the key reaches neither. Expect `200`, a count of at least `1` twice, then `0` twice.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/anthropic/v1/messages/count_tokens -H "$auth" -H "$version" -H 'content-type: application/json' -d '{"model":"m","messages":[{"role":"user","content":"verify-marker"}]}'
   grep -c verify-marker logs/gateway/gateway.jsonl
   docker logs ltd-gateway 2>&1 | grep -c verify-marker
   grep -c "$(cat ~/.config/ltd/llama-api-key)" logs/gateway/gateway.jsonl
   docker logs ltd-gateway 2>&1 | grep -c "$(cat ~/.config/ltd/llama-api-key)"
   ```

4. Claude Code goes through the gateway. Start a session (`agent/sandbox.sh`), send one message, then run a subagent and `/compact`, so each kind of request Claude Code sends meets the schemas: none should get `400`. Each request logs `incoming request`, `request completed` and `upstream request completed`, on the console and in `gateway.jsonl`. Stop the gateway with Ctrl-C while a response is streaming: the console shows `stopping`, then `upstream request aborted`.

5. The system message rewrite works. The first `main` request shows `1` rewritten message and status `200`, and its roles go from `["user","system"]` as sent to `["user","user"]` as forwarded.

   ```sh
   id=$(jq -r 'select(.msg == "client request" and .clientRequestHeaders["x-claude-code-request-class"] == "main") | .reqId' logs/gateway/gateway.jsonl | head -1)
   jq -c --arg id "$id" 'select(.reqId == $id) | select(.msg == "upstream request").rewrittenMessages, select(.msg == "upstream request completed").upstreamStatus' logs/gateway/gateway.jsonl
   jq -c --arg id "$id" 'select(.reqId == $id) | (.clientRequestBody // .upstreamRequestBody // empty) | [.messages[].role]' logs/gateway/gateway.jsonl
   jq -r --arg id "$id" 'select(.reqId == $id) | .upstreamRequestBody // empty | .messages[1].content' logs/gateway/gateway.jsonl | head -5
   ```

   With `GATEWAY_REWRITE_SYSTEM_MESSAGES=0`, those requests get the original `500`.

6. The unit tests pass: `pnpm test`.

7. The container is locked down. Expect `node`, `true`, `[ALL]` and a binding to `127.0.0.1` only, then `Read-only file system`, a `CapEff` of all zeros, and a listener on `127.0.0.1:9930` only.

   ```sh
   docker inspect ltd-gateway --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{json .HostConfig.PortBindings}}'
   docker exec ltd-gateway sh -c 'touch /probe; grep CapEff /proc/self/status'
   lsof -nP -iTCP:9930 -sTCP:LISTEN
   ```

## Changes from the first gateway

Until 2026-11-11, `gateway/` was a Node server without a framework, logging through LogTape. Its replacement differs in ways accepted in review:

- Routes are under `/anthropic`, so `ANTHROPIC_BASE_URL` ends in `/anthropic`, and the default port is `9930`.
- An unknown `Host` gets `404`, as an unknown path does, rather than `403`.
- The token is accepted only as `Authorization: Bearer`, not `x-api-key`, and defaults to the placeholder rather than being required.
- Headers, query and body are checked against schemas, and refused with `400`.
- The body is always re-encoded as JSON, even when nothing was rewritten.
- Only `authorization`, `content-type` and `content-length` go upstream, and only `content-type` comes back.
- `llama-server`'s `401` or `403` gets `502`, and error bodies are Fastify's own.
- The key comes from `UPSTREAM_API_KEY` rather than a file.
- Log levels are pino's, so `warn` rather than `warning`, and request bodies are logged at `trace` rather than `debug`.
- Only listed request headers are logged, and no response headers, bodies or returned byte counts. Claude Code's request class is on the `debug` line, not the default `info` one.
- There's no log rotation or startup summary, and a configuration error reports only the first problem.
