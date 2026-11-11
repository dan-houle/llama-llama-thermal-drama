# gateway

A logging proxy between Claude Code and `llama-server`: it forwards only what its access control allows, adds `llama-server`'s key, and logs each request.

```
Claude Code (Docker) ──► ltd-gateway:9930 (Docker) ──► llama-server 127.0.0.1:9931 (Mac)
```

Responses stream through as they arrive. Bodies go through unchanged except for the system message rewrite, and headers are rewritten as any proxy's are: see Access control. Its only runtime dependency is LogTape, for logging: three packages with no dependencies of their own.

## Run

`docker compose up`, from the repo root, runs it with one console line per request. Each start rebuilds the image, which needs Docker Hub, and npm when the dependencies or base image change.

## Configuration

Environment variables override the defaults in `src/config/defaults.ts`. `src/config/readConfig.ts` checks them at startup: if any is invalid, the gateway doesn't start, and the error lists every problem. An empty variable counts as unset.

| Variable                          | Default                                  | What it does                                                       |
| --------------------------------- | ---------------------------------------- | ------------------------------------------------------------------ |
| `GATEWAY_HOST`                    | `127.0.0.1`                              | The address to listen on                                           |
| `GATEWAY_PORT`                    | `9930`                                   | The port to listen on                                              |
| `UPSTREAM_HOST`                   | `127.0.0.1`                              | `llama-server`'s host                                              |
| `UPSTREAM_PORT`                   | `9931`                                   | `llama-server`'s port                                              |
| `GATEWAY_REWRITE_SYSTEM_MESSAGES` | `1`                                      | `0` turns the system message rewrite off                           |
| `GATEWAY_MAX_BODY_MB`             | `16`                                     | The largest request body, in MiB, up to 100; a bigger one gets 413 |
| `GATEWAY_CLIENT_TOKEN`            | none: required                           | The token clients must send                                        |
| `UPSTREAM_KEY_FILE`               | `~/.config/ltd/llama-api-key`            | The file holding `llama-server`'s key                              |
| `GATEWAY_LOG_FILE`                | `logs/gateway/gateway.jsonl` in the repo | The log file                                                       |
| `GATEWAY_LOG_MAX_MB`              | `100`                                    | The log file's size, in MiB, before it rotates                     |
| `GATEWAY_LOG_ROTATED_FILES`       | `10`                                     | How many rotated logs to keep, besides the current one             |
| `GATEWAY_LOG_LEVEL`               | `info`                                   | The lowest level logged: see Logs                                  |

Under compose, the container always listens on 9930, and `GATEWAY_PORT` instead sets the port published on `127.0.0.1`, which the agent doesn't use. `UPSTREAM_PORT`, `GATEWAY_REWRITE_SYSTEM_MESSAGES`, `GATEWAY_MAX_BODY_MB`, `GATEWAY_LOG_LEVEL`, `GATEWAY_LOG_MAX_MB` and `GATEWAY_LOG_ROTATED_FILES` are passed through when set, from the shell or from a `.env` file at the repo root, which Compose reads: copy [`.env.example`](../.env.example). `compose.yaml` sets the rest.

## The container

The image holds the compiled JavaScript, `package.json` and LogTape, built in a stage that installs everything from `pnpm-lock.yaml`.

`compose.yaml` runs it as `node` (uid 1000) with no capabilities, `no-new-privileges`, a read-only root filesystem, and limits of 1 CPU, 1 GB and 256 processes. It mounts `logs/gateway/` read-write and the key file read-only, so this repo and `~/.config/ltd` must be shared with Docker Desktop. Without the key file the container doesn't start.

`llama-server` runs on the Mac for the Metal GPU, and the gateway reaches it at `host.docker.internal`. The gateway is on `ltd-bridge`, for that route and its published port, and on `ltd-internal`, the agent's only network.

## Access control

The agent holds a fixed placeholder, `ltd-sandbox-placeholder`, instead of `llama-server`'s key. `src/access/accessRefusalFor.ts` checks, in order:

| The request needs                                                                     | Otherwise |
| ------------------------------------------------------------------------------------- | --------- |
| A `Host` of `ltd-gateway`, `127.0.0.1` or `localhost`, on any port                    | `403`     |
| `POST` to `/v1/messages` or `/v1/messages/count_tokens`, with or without `?beta=true` | `404`     |
| The placeholder, as `Authorization: Bearer <placeholder>` or `x-api-key`              | `401`     |

Access control decides from the headers alone, so a refused request's body is never kept: Node reads and discards it. A request that passes has its body read, up to `GATEWAY_MAX_BODY_MB`: a bigger one is read to its end and dropped, so the client gets a `413` rather than a cut connection, and it's logged as refused with the size it sent and no body.

A request that passes goes to `llama-server` with the real key in place of the placeholder, with `Host` and `Content-Length` set for that connection, and without hop-by-hop headers such as `Connection` and `Transfer-Encoding`. `src/headers/withoutHopByHopHeaders.ts` strips those from the response too. Everything else goes as sent. Nothing else is reachable, `/slots` and `/health` included. The placeholder isn't secret, so anything on the Mac or in a container can send it. Websites can't: a cross-origin page must send it in a header, which needs a preflight, and the preflight, an `OPTIONS`, gets `404`. A page using DNS rebinding needs no preflight, but sends its own domain as `Host`, which gets `403`, unless that domain is `ltd-gateway` (`docs/backlog.md`). The unit tests send both; the attacks themselves are untested.

Bodies aren't inspected: `llama-server` runs with `--offline` and no vision projector, so nothing in a body can make it fetch. A body can still carry `llama-server`'s own request fields, such as sampling settings, so a client could slow or stall generation for itself and any other session. That's accepted: the gateway's only client is the agent, and the body limit bounds what it can send.

## The system message rewrite

Claude Code doesn't recognize the model, so it sends some reminders, starting with the environment details, as `role: "system"` entries inside `messages`. Qwen's templates accept a system message only at the start, so `llama-server` answers `500` and Claude Code retries until it gives up.

On both Messages paths, `src/systemMessages/rewriteSystemMessagesAsUserReminders.ts` turns each such entry into a `role: "user"` message in the same position, wrapped in `<system-reminder>` tags unless it already is. Nothing moves, so earlier history renders the same and the prompt cache stays valid. Appending to the previous user message instead would put the reminder ahead of that message's tool results, since `llama-server` renders text first.

## Logs

The gateway logs through LogTape at `GATEWAY_LOG_LEVEL` and above, to the console and to `logs/gateway/gateway.jsonl` alike. The startup line shows the level and the file's path in the container. Each request logs:

| Level     | Entry                                     |
| --------- | ----------------------------------------- |
| `debug`   | Its whole record, with headers and bodies |
| `info`    | A summary, when it was forwarded          |
| `warning` | A summary, when it was refused            |
| `error`   | A summary, when it failed                 |

So `info`, the default, keeps a summary of every request, and `debug` adds the records. A request whose client leaves before its body has arrived gets no record, only a `debug` line saying it was dropped. The gateway's own messages use the same levels: the startup and stopping lines are `info`, a request it failed to handle `error`, and a failed start `fatal`. `trace` keeps what `debug` does.

A summary has no headers or bodies. A record adds `request`, `upstream_response` and, when the system message rewrite changed the request, `forwarded_body`; `src/log/types/ExchangeRecord.ts` has every field. `status` is what the client was answered, or `499` if the exchange ended before an answer. A refused request has `gateway_response`, the gateway's own answer, in place of `upstream_response`, and one that access control refused has `bytes.received` of `0`, since its body wasn't read.

LogTape writes each entry as it's logged, with only the `fsync` off the event loop, so at `debug` a large record briefly holds up responses streaming at the same time. Stopping the gateway ends each open exchange with a record saying so, then flushes the log, so a stop loses no record. A write that would take the file past `GATEWAY_LOG_MAX_MB` first renames it `gateway.jsonl.1`, older ones move up to `.2` and so on, and the oldest past `GATEWAY_LOG_ROTATED_FILES` is deleted, so the defaults keep at most 11 files of 100 MiB.

Each line of the file is LogTape's JSON: `@timestamp`, `level` (`DEBUG`, `INFO`, `WARN`, `ERROR` and so on), `message` and `logger`, then the entry's fields. The console prints only the message, with the time in UTC, e.g. `12:04:06.456Z [INF] gateway: request 7: main POST /v1/messages 200 in 1834ms`, so bodies never reach it. `main` is Claude Code's `x-claude-code-request-class` header (`main`, `subagent`, `compaction` or `auxiliary`), or `none`. A refused request's line ends with `refused`, a failed one's with the error, and a record's line gives its sizes, e.g. `request 7: received 54321 bytes, forwarded 54400, returned 2345`.

`authorization`, `x-api-key`, `proxy-authorization` and `cookie` are logged as `<redacted>` wherever a field has one of those names, so a field with that name in a request body is redacted too. Everything else in a record is logged as sent, including your code and prompts, which is why `logs/` is gitignored.

## Code

`src/main.ts` reads the configuration and starts the server. A request goes through `GatewayServer`, which checks access from its headers, reads its body, and refuses it or sends it to `llama-server` as a `ForwardedExchange`, which streams the response back. An exchange's record is built once, when it ends, by `GatewayServer` for a refusal and by `ForwardedExchange` otherwise, and `logExchange` writes it.

The conventions are in [`docs/typescript.md`](../docs/typescript.md). `GatewayServer` and `ForwardedExchange` are tested against a mock `llama-server`, and LogTape logs to a capture (`src/log/configureLogging.mock.ts`). `src/main.test.ts` runs the gateway as a process: it won't start without a token or a key, and otherwise logs where it listens.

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

`pnpm --filter ltd-gateway start` runs it without Docker. It needs `GATEWAY_CLIENT_TOKEN`; Configuration lists every variable.

## Verify

Run from the repo root with the server up and the gateway started with `GATEWAY_LOG_LEVEL=debug docker compose up`, since steps 3 and 5 read whole records:

```sh
auth="Authorization: Bearer ltd-sandbox-placeholder"
tokens() { curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/v1/messages/count_tokens -H 'content-type: application/json' -d '{"model":"m","messages":[{"role":"user","content":"hi"}]}' "$@"; }
```

1. Traffic passes with the placeholder. Expect `ok` from the server, then `200` through the gateway.

   ```sh
   curl -s localhost:9931/health; echo
   tokens -H "$auth"
   ```

2. Access control and the body limit refuse the rest. Expect `401` with no token, `401` with the real key, `404` for two other paths, `403` for another `Host`, and `413` for a body over the limit.

   ```sh
   tokens
   tokens -H "Authorization: Bearer $(cat ~/.config/ltd/llama-api-key)"
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/health
   curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/slots -H "$auth"
   tokens -H "$auth" -H 'Host: evil.example'
   head -c 17000000 /dev/zero | curl -s -o /dev/null -w '%{http_code}\n' localhost:9930/v1/messages -H "$auth" -H 'content-type: application/json' --data-binary @-
   ```

3. The key never reaches the logs. Expect `<redacted>`, then `0`.

   ```sh
   tail -1 logs/gateway/gateway.jsonl | jq -r '.request.headers.authorization'
   grep -c "$(cat ~/.config/ltd/llama-api-key)" logs/gateway/gateway.jsonl
   ```

4. Claude Code goes through the gateway. Start a session (`agent/sandbox.sh`) and send one message: each request gets a summary and a record, on the console and in `gateway.jsonl`. Stop the gateway with Ctrl-C while a response is streaming: the console shows `stopping`, and the request's record has `the gateway stopped before the response ended` as its `error`.

5. The system message rewrite works. The first `main` request's record shows `rewritten_system_messages` as `[1]` and status `200`, and its roles go from `["user","system"]` as sent to `["user","user"]` as forwarded.

   ```sh
   f=$(jq -c 'select(.level == "DEBUG" and .class == "main")' logs/gateway/gateway.jsonl | head -1)
   printf '%s\n' "$f" | jq -c '.rewritten_system_messages, .upstream_response.status'
   printf '%s\n' "$f" | jq -c '[.request.body.messages[].role], [.forwarded_body.messages[].role]'
   printf '%s\n' "$f" | jq -r '.forwarded_body.messages[1].content' | head -5
   ```

   With `GATEWAY_REWRITE_SYSTEM_MESSAGES=0`, those requests get the original `500`.

6. The unit tests pass: `pnpm test`.

7. The container is locked down. Expect `node`, `true`, `[ALL]` and a binding to `127.0.0.1` only, then `Read-only file system`, a `CapEff` of all zeros, and a listener on `127.0.0.1:9930` only.

   ```sh
   docker inspect ltd-gateway --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.CapDrop}} {{json .HostConfig.PortBindings}}'
   docker exec ltd-gateway sh -c 'touch /probe; grep CapEff /proc/self/status'
   lsof -nP -iTCP:9930 -sTCP:LISTEN
   ```
