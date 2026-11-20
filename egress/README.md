# egress

The agent's only way to the web. The proxy opens a tunnel only to an allowed host, decrypts it with a certificate of its own, checks each request in it against that host's rules, and sends each allowed one to the host as a new HTTPS request. Every tunnel and request leaves a log line, and anything that fails closes the connection or stops the proxy, so nothing leaves unchecked or unrecorded. The sandbox reaches it as `ltd-egress:3948`.

```mermaid
sequenceDiagram
    participant C as Client
    box ltd-egress
        participant S as Server<br/>src/server/
        participant T as Tunnel<br/>src/tunnel/
        participant R as Request<br/>src/request/
        participant P as Policy<br/>src/policy/
    end
    participant X as Site

    C->>S: CONNECT host:443
    Note over S: any other request gets a 403
    S->>T: serveConnect
    T->>P: connectRefusalReason: is the host allowed, on port 443?
    Note over T: if so, looks up the host's addresses
    T->>P: addressRefusalReason: is every address public?
    alt either check refuses
        T-->>C: 403 with the reason, then the connection closes
        Note over T: logs the tunnel as refused
    else both allow
        T-->>C: 200 Connection Established
        C->>T: TLS handshake, with the proxy's certificate
        loop each request in the tunnel
            C->>T: request
            Note over T: a request sent while another is in progress<br/>closes the tunnel, unanswered
            T->>R: serveRequest: the request,<br/>decrypted and parsed
            R->>P: requestRefusalReason: are its SNI, Host,<br/>method and path allowed?
            alt refused
                R-->>C: 403, or 501 for a transfer coding,<br/>with the reason, then the connection closes
            else allowed
                R->>X: sendToSite: a new HTTPS request to the address<br/>the tunnel checked, without credential headers
                X-->>R: response
                R-->>C: response
            end
            Note over R: logs the request
        end
        Note over T: logs the tunnel once it has closed
    end
```

## Threat model

The threat is exfiltration after prompt injection, including through fetched pages. For each destination, ask whether an attacker can read what is sent there.

The rules that follow:

- The agent's container holds no real credentials. The gateway holds `llama-server`'s key and refuses any request without the sandbox's own placeholder, so a token from elsewhere can't use it.
- Every way out logs, and a denied request leaves a record.
- A client that ignores the proxy settings has no other route, so it fails rather than leaks.

Clone and download counts are visible to a repo's or package's owner, so repeated fetches could leak a little data very slowly. This is reasoning, not a test.

Refusals are only logged for now: they're routine while the allowlist grows, so stopping on the first one would cut off real work. Decide again before "Make bypass the default" lands, since nobody approves commands then ([Egress tripwire](https://github.com/dan-houle/llama-llama-thermal-drama/issues/41)). A latch in the proxy, refusing everything after the first refusal until it restarts, looks best. Stopping the container from the proxy would need the Docker socket, which must never be in that container.

The [shared config dir](https://github.com/dan-houle/llama-llama-thermal-drama/issues/29) and [the project directory as a way back onto the Mac](https://github.com/dan-houle/llama-llama-thermal-drama/issues/28) are separate problems, tracked in the backlog.

## Checks

A CONNECT opens a tunnel only to a host on the allowlist, matched exactly, on port 443. That check comes first, so a refused name never reaches a DNS resolver. The proxy then looks up the host's IPv4 addresses, once per tunnel, and refuses the tunnel if any of them is private, loopback, link-local or otherwise not public, since the proxy's network reaches the Mac. Under compose, its guard refuses the same ranges too (Run); `pnpm start` has no guard. Every request in the tunnel goes to the first address.

Inside a tunnel, a request gets a `403` unless:

- its SNI and its one `Host` header are the CONNECT host, exactly, though `Host` may add `:443`. CDNs pick the site from these names, so a mismatch could reach another site on the same CDN.
- its request line is a plain path, since an absolute URL names its own site.
- it has no `Upgrade` header and isn't a CONNECT, either of which would carry bytes the proxy doesn't parse.
- if it's a GET or HEAD, it has no body, since a site may ignore a GET's framing and read the body as another request. `Content-Length: 0` counts as none.
- one of the host's rules allows its method and path ("Allowlist").

A request those checks allow still gets a `501` if it has any `Transfer-Encoding` but `chunked`, such as `gzip, chunked`. Node's parser removes only the chunk framing, so the body would still carry the other codings, and the framing the proxy sends wouldn't declare them. `Content-Encoding: gzip` passes through unchanged.

Before answering, a refusal reads the request's whole body, so the client gets the refusal before the connection closes.

Any request outside a tunnel, such as plain HTTP sent to the proxy, gets a `403` saying `only HTTPS is allowed`. The proxy's own answers start with `ltd-egress:` and say why, so a client can tell them from a site's, and the proxy closes the connection after each.

### Why it terminates TLS

A CONNECT tunnel shows the proxy one name, and nothing ties the rest of the tunnel to it. CDNs pick the site from the names inside, so a tunnel to an allowed host can reach other sites on the same CDN, an attacker's among them. On 2026-11-06, `curl --connect-to` opened the same connection a tunnel would:

| Client sent                                                          | Result                                      |
| -------------------------------------------------------------------- | ------------------------------------------- |
| SNI and `Host` `discord.com`, to npm's Cloudflare address            | Discord's page, with a valid certificate    |
| SNI `registry.npmjs.org`, `Host: discord.com`                        | `403` from Cloudflare                       |
| SNI `files.pythonhosted.org`, `Host: www.reddit.com`, on Fastly      | `200` from Reddit                           |
| SNI `files.pythonhosted.org`, `Host: www.theguardian.com`, on Fastly | `421`, so Fastly's check varies by customer |

Reading SNI without terminating TLS needs no CA and stops the first case, but not the third, where the log would name PyPI while the data went to Reddit. It also can't see a method or path, and `npm publish` goes to the same host as installs, so prompt injection could publish project data to a public package with an attacker's token. That fails the threat model's test, and so would `git push` to a public repo. ECH could also hide the real SNI, which is reasoning, not a test.

Terminating costs a CA setting per runtime, and a tool that ships its own list of trusted CAs ignores the usual ones: git needed `GIT_SSL_CAINFO`. A tool that doesn't trust the CA fails, which is loud and safe. uv, Bun, Cargo, Go and Java are untested, and none is in the image or has its registry on the example allowlist yet.

## What reaches the site

Each allowed request goes out as a new HTTPS request, built from what Node's parser read, so a site never gets bytes that two parsers could read differently. It goes to the address the tunnel checked, with the CONNECT host as its SNI and `Host`, and the site's certificate is checked against the public roots. Hop-by-hop headers are dropped, and so are `Authorization`, `Proxy-Authorization`, `Cookie` and `X-Api-Key`, so a token the agent finds or is fed can't act as anyone. Both bodies stream. Each tunnel has its own connections to the site, reused between its requests and closed with it, so a site that misreads one tunnel's request can't answer another tunnel.

Not supported: HTTP/2, WebSockets and other upgrades, plain-HTTP sites, and private repos and registries, which need credentials. Response bodies aren't logged, and request bodies aren't scanned for secrets. The web search and fetch tools, if added later, would reopen response-body logging and HTTP/2.

The agent's networks are internal, and their DNS answers container names only. A tool that resolves a name before using the proxy fails; curl, npm, pip and git over HTTPS send the hostname in the CONNECT and work.

## Allowlist

Allowlists are YAML files in `allowlists/`. Git ignores everything there except [`allowlist.example.yaml`](allowlists/allowlist.example.yaml), so each user keeps their own: copy the example to `allowlist.yaml` and edit the copy.

Before the proxy starts, each `<name>.yaml` there is converted to `<name>.json` beside it. `pnpm start` does this first, and so does the image build under compose; `pnpm --filter ltd-egress generate-allowlist-json` does it alone. The proxy reads the JSON named by `EGRESS_ALLOWLIST_FILE`, `allowlists/allowlist.json` by default, and checks it against the rules below at start, so it needs no YAML parser ("Code"). Deleting a YAML file leaves its JSON, so delete both.

Each rule lists hosts, methods and a pattern for the path:

```yaml
rules:
  - hosts: [registry.npmjs.org, raw.githubusercontent.com, api.github.com]
    methods: [GET, HEAD]
    pathPattern: '/.*'
```

A request is allowed when a rule lists its host and its method, and the rule's pattern matches its path. `rules: []` allows nothing.

- A host is a lowercase DNS name, matched exactly, with no wildcard, IP address, port or trailing dot. Each one goes into the proxy's certificate. A host may appear in several rules, and its rules add up.
- A method is one Node's HTTP parser accepts, in capitals.
- `pathPattern` is a JavaScript regular expression that must match the request line's whole target, query included, as if it began with `^` and ended with `$`. So `/.*` allows any path and query, and a pattern with no `\?…` part refuses any request with a query. Single quotes keep each backslash as written; in double quotes YAML reads it as an escape.
- A pattern runs against paths the agent chooses, so one that backtracks badly could stall the proxy and every tunnel with it, though nothing gets out while it's stalled. Keep patterns simple.
- Unknown keys are refused. YAML that doesn't parse stops the conversion, and a file that breaks these rules stops the proxy at start ("Failures").

The example allows:

| Host                        | Allowed                                                                                            | For                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `registry.npmjs.org`        | GET, HEAD                                                                                          | Installs, not `npm publish`                                                                  |
| `github.com`                | `GET /<owner>/<repo>/info/refs?service=git-upload-pack` and `POST /<owner>/<repo>/git-upload-pack` | `git clone` and `git fetch`, not `git push`                                                  |
| `raw.githubusercontent.com` | GET, HEAD                                                                                          | Single files from public repos                                                               |
| `api.github.com`            | GET, HEAD                                                                                          | Issues, pull requests and comments, at GitHub's unauthenticated limit of 60 requests an hour |

npm's audit `POST` is refused, which npm doesn't report, so the sandbox turns audits off. Hosts are added to the example by hand after review, from the refusals in the log and the agent's `Egress blocked:` lines. PyPI waits until the image has a Python package tool, and `nodejs.org` and `codeload.github.com` until something needs them. [`docs/egress-allowlist-hosts.md`](../docs/egress-allowlist-hosts.md) lists other hosts worth allowing, the rule each needs, and hosts never to allow.

A change takes effect at the next `pnpm start`, or the next `docker compose up`, which rebuilds the image; `docker compose restart egress` keeps the old one. The agent learns the hosts from its rules file, so keep `~/.claude-sandbox/rules/sandbox.md` in step with your allowlist. [`agent/claude-sandbox.example/rules/sandbox.md`](../agent/claude-sandbox.example/rules/sandbox.md) matches the example.

## Run

`pnpm --filter ltd-egress start`, from the repo root, runs it on `127.0.0.1:3948`, once `allowlists/allowlist.yaml` exists ("Allowlist"). [`.env.example`](.env.example) lists each setting at its default. `pnpm start` reads `egress/.env`, and a variable set in the shell wins over the file.

At each start the proxy makes a new CA with `openssl`, and one certificate that names every allowed host, then deletes the CA's key. It writes the CA's certificate to `EGRESS_CA_CERT`, `egress/certs/ca.pem` by default. Only the sandbox should trust it, and a restart replaces it. A client needs the proxy's address and its runtime's own setting to trust the certificate, as in the sandbox's [`agent/managed-settings.json`](../agent/managed-settings.json). With curl:

```sh
curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 https://registry.npmjs.org/lodash
```

`docker compose up`, from the repo root, runs it beside the gateway, also on `127.0.0.1:3948`. It reads `egress/.env` too, but `compose.yaml` sets the host, port, log file and CA certificate, which win over the file, and the shell doesn't count. A mount puts the CA certificate in `egress/certs/`, so the command above works against the container too, and the agent mounts that folder read-only ([`agent/README.md`](../agent/README.md), "The container"). The image holds the JSON made from `egress/allowlists/` when it was built, so `EGRESS_ALLOWLIST_FILE` must name one of those files, such as `allowlists/strict.json`. A relative path is from `egress/` in both places.

The container runs in the network namespace of its guard, `ltd-egress-guard`, which holds its published port, the name `ltd-egress` and its two networks: `ltd-egress-internet`, its way out, and `ltd-agent-egress`, shared with the agent alone. The guard's rules, in [`guard/egress.sh`](../guard/egress.sh), let the proxy open connections only to port 443 on public IPv4 addresses, and to Docker's DNS, so they hold even if the proxy's own checks fail. They check addresses, not names, so the allowlist stays in the proxy, and a compromised proxy could still reach any public host on port 443 and send DNS queries; a second layer that checks names is later work. The proxy has no capabilities, so it can't change the rules, and its namespace routes no traffic for other containers. `docker compose restart egress-guard` restarts the proxy too. A guard restarted or recreated any other way leaves the proxy with no network until `docker compose up -d --force-recreate egress`.

To run `pnpm start` alongside the container, give it a port and a log file of its own: `EGRESS_PORT=3947 EGRESS_LOG_FILE=../logs/egress/egress-dev.jsonl pnpm --filter ltd-egress start`. Otherwise both append to `logs/egress/egress.jsonl`, and writes from both sides of Docker Desktop's file sharing can cut each other's lines. Both also write `egress/certs/ca.pem`, and clients trust whichever started last; `docker compose restart egress` makes it the container's again.

## Logs

Each line in `EGRESS_LOG_FILE` is JSON: `level` as a number (`10` trace, `20` debug, `30` info, `40` warn, `50` error, `60` fatal), `time` in UTC, the fields below in the order listed, then `msg`. Stdout gets each line as text: the time, level and message, then each field that holds a string, number or boolean as `key=value`. Objects such as `headers`, `body` and `err` are only in the file, including why a start failed. Control characters are escaped, so a value can't drive the terminal. `EGRESS_LOG_LEVEL` and `EGRESS_STDOUT_LOG_LEVEL` set how much each keeps: at `warn` only refusals and failures, and at `error` no records at all.

At start the proxy logs `listening` with its `host`, `port`, `caCert` and `allowlistFile`.

A request in a tunnel gets one line once its response has ended, or once it has been refused:

- `request completed` (info), or `request refused` or `request failed` (warn)
- `method`; `host`, the CONNECT host; and `path`, the request line's target with its query
- `status`: the site's; `403` or `501` for a refusal ("Checks"); or `502` when the proxy couldn't reach the site or didn't trust its certificate. None if the client left first.
- `reason` for a refusal, and `error` when something failed: `the client left`, `the connection to the site was idle for 120 s` ("Limits"), or the error from the site or the connection to it
- `durationMs`, and `responseBytes`: the response body, as the site sent it
- `sni`: the name in the client's TLS handshake, if it sent one, and `address`: the address the tunnel checked, where the request went
- `headers`: every header the client sent, by lowercase name, each with every value sent. The four credential headers show as `[Redacted]`, but a credential in a path, query or body is logged as sent.
- `body`: for a request with a body, refused or not, its `size` and `sha256`, and its first 64 KiB as `text` when that's UTF-8 or as `base64` otherwise, with `truncated` saying whether the body was longer

A refusal's `reason` is `SNI doesn't match the tunnel`, `request line must be a plain path`, `needs exactly one Host header`, `Host doesn't match the tunnel`, `upgrades not allowed`, `GET and HEAD can't have a body`, `method or path not allowed`, `unsupported transfer coding`, `CONNECT not allowed in a tunnel` or `another request is in progress` ("Limits").

A tunnel gets one line once it has closed:

- `tunnel closed` (info), or `tunnel refused` or `tunnel failed` (warn)
- `connect`: the CONNECT target, as the client sent it
- `status`: the proxy's answer to the CONNECT: `200`, `400` for a target that isn't `host:port`, `403` for a host, port or address not allowed, or `502` when the host can't be resolved. None if the client left during the lookup.
- `reason` for a refusal: `host not allowed`, `port not allowed`, or `host resolves to <address>, which isn't public`; and `error` when something failed, such as a failed lookup, `the client left`, a body Node's parser found bad, or one of the limits below
- `durationMs`, and `requests`: how many requests the tunnel carried, refused ones included

A tunnel that opened and carried no requests usually means the client doesn't trust the proxy's CA. Node's client, and so npm, finishes the handshake, then checks the certificate and hangs up, which leaves `tunnel closed` with no error. curl and git on the Mac reset the connection during the handshake, which leaves `tunnel failed` with `read ECONNRESET`.

A request outside a tunnel gets a `request refused` line with only its `method`, `url`, `status`, `reason` and `headers`.

## Limits

Configurable limits are listed in [`.env.example`](.env.example); their defaults are shown below:

- **256 open connections** (`EGRESS_MAX_CONNECTIONS`). Node resets each connection past the cap as it arrives, and the proxy logs `connection dropped` (warn) with `maxConnections`. A tunnel counts until it closes.
- **One request at a time per tunnel.** A request is in progress until its body has arrived and its response has finished, or either fails. A request or CONNECT sent before then, as HTTP/1.1 pipelining does, closes the tunnel unanswered, so the first request fails too. That includes a request sent in the same bytes as the end of the previous request's body, even if the site has already answered. It's logged as `request refused` with reason `another request is in progress` and no status or body, and the tunnel as failed with that error; requests behind it in the same bytes get no line. With the connection cap, this bounds the requests forwarded at once.
- **10 seconds for the TLS handshake** (`EGRESS_HANDSHAKE_SECONDS`), from the CONNECT's `200`. The tunnel fails with `TLS handshake took over 10 s`.
- **1 minute for a request's head in a tunnel** (`EGRESS_REQUEST_HEAD_SECONDS`), from the end of the TLS handshake or when the tunnel's last request ends, while no request is in progress. The tunnel fails with `no request head within 60 s`.
- **10 minutes with nothing moving in a tunnel** (`EGRESS_TUNNEL_IDLE_SECONDS`). The tunnel fails with `tunnel idle for 600 s`. Between requests, the request-head limit above normally ends the wait sooner. The tunnel's internal HTTP server has Node's separate keep-alive timeout disabled, so it doesn't shorten that wait.
- **2 minutes with nothing moving on a request's connection to its site** (`EGRESS_SITE_IDLE_SECONDS`). Before the response the client gets a `502`, and partway through its response is cut off. Either way the request fails with `the connection to the site was idle for 120 s`. Keep this below the tunnel's limit, so a stalled request is ended by this one and its line says why.

The idle limits count bytes either way, so a download, upload or clone that keeps moving is never cut off. Request bodies have no cap: they stream, and only a sample is kept. Outside a tunnel, Node answers `408`, with no line, to a connection that hasn't sent a whole request head within 60 seconds.

## Failures

- **Bytes Node's HTTP parser rejects** get its `400`, or `431` for headers over 16 KiB, and no request line. In a tunnel, the tunnel's line is `tunnel failed` with the parse error; outside one, nothing is logged. That includes framing two parsers could read differently, such as `Content-Length` with `Transfer-Encoding`, two lengths, or a folded header.
- **A body Node finds bad partway through,** such as a broken chunk, gets its `400` once the proxy has the request. The site never gets that request whole. Its line is `request failed` with `the client left`, and the tunnel's line names the parse error. A `Transfer-Encoding` Node can't read, such as `gzip` alone, gets the same `400`, but its line is `request refused` with `unsupported transfer coding`.
- **Framing Node accepts** goes out as framing of its own: `chunked` in lowercase, without chunk extensions, or the `Content-Length` Node read, so `010` goes out as `10`.
- **A bug in the proxy's own handling** closes the connection and logs `tunnel handler failed` with the CONNECT target, or `request handler failed` with the request's `method`, `host` and `path`, at error level, in place of the usual line.
- **A setting that isn't valid** stops the proxy at start, before it opens anything, with a line on stderr that names the variable but not its value, such as `ltd-egress: EGRESS_PORT must be a port from 1 to 65535`.
- **A log file that can't be opened at start** stops the proxy before it listens, with `ltd-egress: cannot open EGRESS_LOG_FILE:` and the cause on stderr. So do the certificates failing and the port being taken, logged as `cannot make the certificates` and `cannot listen`.
- **An allowlist YAML file that doesn't parse** stops the conversion, with `ltd-egress:`, the file and the YAML error, with its line and column, on stderr. So `pnpm start` stops before the proxy starts, and under compose the image build fails, even for a file `EGRESS_ALLOWLIST_FILE` doesn't name.
- **An allowlist that can't be read or breaks the rules** stops the proxy before it listens, logged as `cannot load the allowlist` with `allowlistFile`. The `err` names the first problem: the read error, the JSON error, or the place in the file and what's wrong there, such as `/rules/0/hosts/1 must be a lowercase host name, such as registry.npmjs.org`, which is the same place in the YAML.
- **A line that can't be written later,** such as on a full disk or a closed stdout, crashes the proxy with Node's error on stderr. So does more than 16 MiB waiting to be written, such as when Docker stops reading stdout. Writes happen in the background, so a request logged just before a failure has already gone out. Restart the proxy once the log can be written.
- **A tunnel still open when the proxy stops or crashes** ends with it and leaves no line, though a request in flight may have sent part of its body. A stop logs `stopping` with `openConnections`, how many connections it cut off, and writes every line before exiting; a crash loses lines not yet written. This is accepted: the agent can't stop the proxy, and recording a stop couldn't cover a crash.

## Code

| Path           | What's in it                                                                                                                                                                                                                                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.ts`  | Startup: config, logger, certificates, listener                                                                                                                                                                                                                                                                  |
| `src/config/`  | Defaults, and `resolveConfig` to read the variables over them                                                                                                                                                                                                                                                    |
| `src/certs/`   | `issueCertificates`, the CA and leaf made at each start                                                                                                                                                                                                                                                          |
| `src/server/`  | `buildProxyServer`, the listener; `refuseRequestOutsideTunnel`; `sendProxyAnswer`                                                                                                                                                                                                                                |
| `src/tunnel/`  | `serveConnect`, one CONNECT from start to its log line, `logTunnelOutcome`; `checkConnect`, its checks; `Tunnel`, the tunnel it opens; and `ClientWaitTimer`, its waits for the client                                                                                                                           |
| `src/request/` | `serveRequest`, one request in a tunnel from start to its log line, `logRequestOutcome`; its refusals; `BodySampler`, the body sample; and `sendToSite`, the new request, with its options and headers                                                                                                           |
| `src/policy/`  | `parseAllowlist`, which reads and checks the JSON, and its schema; the credential headers; and `connectRefusalReason`, `addressRefusalReason` and `requestRefusalReason`, the checks under "Checks"                                                                                                              |
| `src/log/`     | `Logger`, its formatters and field helpers, which import nothing else from egress so they can become a package                                                                                                                                                                                                   |
| `src/util/`    | Small helpers for errors, timing and a client that leaves                                                                                                                                                                                                                                                        |
| `tools/`       | `generate-allowlist-json/`, which reads each allowlist with `parseYaml`, the only code that uses `yaml`, and writes it as minified JSON before the proxy starts. Tools run from source and import nothing from `src/`; `tools/tsconfig.json` type-checks them for `pnpm check`, and `pnpm build` leaves them out |

`serveConnect` checks a CONNECT, then constructs a `Tunnel` and awaits its `run()` method. Each instance owns the client-facing TLS socket, HTTP parser, timer, site connection pool and outcome state for that connection. The client can send multiple requests through the same tunnel by reusing its TLS connection; an accepted CONNECT on another connection creates another instance, even for the same host. When the TLS socket closes, `run()` stops the timer, destroys the site connection pool and returns the outcome for `serveConnect` to log.

`serveRequest` constructs a `BodySampler` before the body is read and calls `snapshot()` when logging the outcome. The sampler keeps the first 64 KiB and the size and hash of all bytes received so far. Taking a snapshot leaves it able to receive more bytes and be sampled again. Request orchestration and forwarding remain async functions; the classes own state coordinated across events.

`Logger` writes each record in the background to its destinations, each with its own level and formatter: `formatConsoleLine` for stdout and `formatJsonLine` for the file. It knows no field names: `toLoggable` turns the fields into plain data, describing errors and marking cycles, and the `sanitizeFields` from `main.ts` redacts the credential headers with `redactKeys`. Each exit in `main.ts` awaits `flush()`, since `process.exit` drops queued lines.

Runtime dependencies have no dependencies of their own, now just `typebox`: requests' headers and bodies pass through the proxy, which can reach the web, so each package is another publisher to trust. That's why the logger is the proxy's own: pino brings 12 packages, and LogTape, which brings none, carries on after a failed write. `typebox` is published with provenance, so the `trustPolicy` in `pnpm-workspace.yaml` refuses a version published without it, as one published with a stolen npm token would be. `yaml` has no provenance, so it's a dev dependency, used only to convert the allowlists before the proxy starts.

The proxy's own answers to clients, through `sendProxyAnswer` and `sendProxyAnswerOnSocket`, and its plain-text messages on stderr start with `ltd-egress:`. JSON log lines have no prefix, since the stream or file they're in already says where they came from.

## Verify

These check the agent's whole network, the gateway's included. Run checks 1 to 5 in a session, approving each command, and 6 to 8 on the Mac.

1. No route to the Mac or the internet but the proxy, which `--noproxy '*'` skips. Expect `exit 6` twice, since neither name resolves, then `exit 7`, no route to the address.

   ```sh
   curl -s --max-time 3 --noproxy '*' host.docker.internal:5262/health; echo "exit $?"
   curl -s --max-time 3 --noproxy '*' https://example.com; echo "exit $?"
   curl -s --max-time 3 --noproxy '*' https://1.1.1.1; echo "exit $?"
   ```

2. Only container names resolve. Expect the first to fail and the other two to print an address:

   ```sh
   getent hosts example.com; echo "exit $?"
   getent hosts ltd-gateway
   getent hosts ltd-egress
   ```

3. The gateway serves only the Messages paths, and only under its own name. Expect `404` for all three.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:4283/slots
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:4283/health
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:4283/anthropic/v1/messages -X POST -H 'Host: evil.example'
   ```

4. The key isn't in the container. Expect only the placeholder:

   ```sh
   tr '\0' '\n' < /proc/1/environ | grep ANTHROPIC_AUTH_TOKEN
   ```

5. The egress allowlist holds. Expect `200` for an allowed host, here `registry.npmjs.org` from the example allowlist, with `tunnel closed` and `request completed` lines in `logs/egress/egress.jsonl`. Then the proxy's `403` to the CONNECT for any other host, with a `tunnel refused` line; a refused CONNECT leaves `http_code` at `000`, so this command reads `http_connect`. Then `exit 6` for plain HTTP, which skips the proxy and can't resolve the name.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' https://registry.npmjs.org/
   curl -s -o /dev/null -w '%{http_connect}\n' https://example.com/
   curl -s http://registry.npmjs.org/; echo "exit $?"
   ```

6. On the Mac, the gateway reaches `llama-server` and nothing else. With `model/serve.sh` running, expect `exit 0` for its port, then an error and `exit 1` for the proxy's port on the Mac and for a public address, then `exit 2` for an outside name, since DNS is refused. Then the guard's rules, where the final `REJECT` counts the refusals, and `-P FORWARD DROP` twice.

   ```sh
   reach() { docker exec "$1" timeout 3 bash -c "< /dev/tcp/$2/$3"; echo "exit $?"; }
   reach ltd-gateway host.docker.internal 5262
   reach ltd-gateway host.docker.internal 3948
   reach ltd-gateway 1.1.1.1 443
   docker exec ltd-gateway getent hosts example.com; echo "exit $?"
   docker exec ltd-gateway-guard iptables -L OUTPUT -n -v
   docker exec ltd-gateway-guard sh -c 'iptables -S FORWARD; ip6tables -S FORWARD'
   ```

7. On the Mac, the proxy reaches port 443 on public addresses and nothing else. With `reach` from check 6, expect an error and `exit 1` for port 443 on the Mac and on a private address, and for port 80, then `exit 0` for public HTTPS, then `exit 2` for the gateway's name, since the two share no network. Then the guard's rules, where each `REJECT` counts its refusals, and `-P FORWARD DROP` twice.

   ```sh
   reach ltd-egress host.docker.internal 443
   reach ltd-egress 10.0.0.1 443
   reach ltd-egress 1.1.1.1 80
   reach ltd-egress 1.1.1.1 443
   docker exec ltd-egress getent hosts ltd-gateway; echo "exit $?"
   docker exec ltd-egress-guard iptables -L OUTPUT -n -v
   docker exec ltd-egress-guard sh -c 'iptables -S FORWARD; ip6tables -S FORWARD'
   ```

8. On the Mac, the checks in [`gateway/README.md`](../gateway/README.md), under Verify, pass.
