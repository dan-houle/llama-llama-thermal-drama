# egress

The agent's only way to the web: a proxy that allows a short list of hosts and requests, and logs every request. [`docs/egress-control.md`](../docs/egress-control.md) covers why it works this way and what it allows.

```
agent (ltd-internal) ──► ltd-egress:3128 ──► registry.npmjs.org, github.com, ... (ltd-bridge)
```

No runtime npm dependencies. Compose doesn't start it yet, so the agent still has no way out.

## Code

`allowlist.json` lists exact hosts, each with rules of methods and an optional pattern for the path and query.

A request goes through `EgressServer`, which checks the CONNECT, terminates TLS and runs the checks in `answerRequest`, then to a `RefusedRequest` or a `ForwardedRequest`, which answers it and writes its log record. Inbound means from the sandbox; outbound means to the sites behind the allowlisted hosts.

| Folder          | What's in it                                                                     |
| --------------- | -------------------------------------------------------------------------------- |
| `src/main.ts`   | Startup: settings, allowlist, certificates, server                               |
| `src/limits.ts` | Body size and idle limits                                                        |
| `src/policy/`   | The decisions: `Allowlist`, `bodyRefusal` and `isPublicAddress`                  |
| `src/inbound/`  | `EgressServer`, `Tunnel`, `RefusedRequest` and `ForwardedRequest`                |
| `src/outbound/` | `Forwarder`, the only way out; `PublicAddressLookup`; the forwarded headers      |
| `src/log/`      | `RequestLog`, the record builders, `BodySample` and the console line             |
| `src/certs/`    | `issueCertificates`: a new CA each start, and one leaf for the allowlisted hosts |

- One class or function per file, with class files in PascalCase. Types and interfaces sit in a `types/` folder beside their owner, one per file.
- A decision is a pure function, or an object built once from configuration such as `Allowlist`, that returns a refusal reason or `null`. Anything holding state across events is a class whose event handlers are its methods. A helper used by one class is a private member of it. No function declares another inside it.
- Tests sit beside what they cover, as `<name>.test.ts`, and stand-ins beside what they replace, as `<name>.mock.ts`. Neither goes into the image.

## Run without Docker

From the repo root, with `openssl` on your PATH:

```sh
pnpm --filter ltd-egress start
curl --proxy http://127.0.0.1:3128 --cacert egress/certs/ca.pem https://registry.npmjs.org/lodash
```

It listens on `127.0.0.1:3128` and writes a new CA certificate to `egress/certs/ca.pem` (gitignored) at each start. Pass it to each client; don't add it to your trust store. `src/main.ts` lists every variable.

## The container

The image is `node:24-trixie-slim` with `openssl`, running the compiled `dist/` as `node` (uid 1000). It builds like the gateway's, from the repo root: `docker build -f egress/Dockerfile .`. Compose will mount three writable places over a read-only root filesystem: `/ca` for the CA certificate, which the agent reads; a tmpfs as `TMPDIR` for the keys; and `logs/egress/`. It won't start if it can't write the log directory or the CA certificate.

## Logs

Each start writes `logs/egress/<timestamp>/requests.jsonl`, in UTC and created with the first record. Each line is one request: `time`, `decision` (`allow` or `deny`), `reason`, `method`, `connect` (the CONNECT target), `sni`, `host`, `path`, `status`, `bytes` (of the response), `address` (the site's), `headers`, `body`, and `error` when something failed. Bytes Node's parser rejects are logged as `malformed request` with its error code.

`authorization`, `x-api-key`, `proxy-authorization` and `cookie` are logged as `<redacted>`. A request body keeps its first 64 KiB, as text or base64, with its size and SHA-256. The console prints one line per request, e.g. `deny PUT registry.npmjs.org /some-package 403 (method or path not allowed)`.

## Changing the allowlist

Edit `allowlist.json` and restart; the allowlist and leaf certificate are fixed at start. Add a host only when a discovery run shows something needs it, with the narrowest methods and path that work, and ask whether an attacker could read what's sent there.

## Development

From the repo root:

```sh
pnpm check          # type check
pnpm test           # no network needed
pnpm lint
pnpm format         # or pnpm format:check
pnpm build          # compiles to dist/, as the image does
```

`src/inbound/EgressServer.test.ts` runs the whole proxy against mock HTTPS sites: every bypass in `docs/egress-control.md`, malformed traffic, ambiguous framing, and a failure injected into each check and the log.
