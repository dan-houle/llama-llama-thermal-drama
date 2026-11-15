# Egress proxy: requirements and build plan

Written 2026-11-13, when it set aside the first version's design and code, and started from what the agent needs and what the threat model forbids. The build plan then rebuilt the proxy in phases, each adding one idea to something that already ran, and was done on 2026-11-15 ("Status"). [`egress-proxy-research.md`](egress-proxy-research.md) covers the prior art behind the design choices.

## Context

- **Who uses it.** Claude Code in the sandbox, which reaches it on `ltd-agent-egress`. Its one other route is the gateway, on `ltd-agent-gateway`, which reaches the model and nothing else.
- **The threat.** Prompt injection, from anything the agent reads, gets the agent to send project data somewhere an attacker can read. For each destination, ask whether an attacker can read what's sent there. A second threat is the proxy itself becoming a way onto the Mac, since its network reaches it.
- **The principles it serves.**
  - Privacy 3, 4 and 5: log where data goes, keep credentials out of logs, and let users opt out.
  - Security 1, 5, 8, 9, 10 and 11: assume the agent is manipulated; it reaches only the gateway and this proxy; it makes no authenticated requests; it can run unattended; nothing outside the machine can reach the proxy; dependencies are few.

## Priorities

- **P0:** must hold before the agent has any route to the proxy.
- **P1:** must hold before sessions run unattended (backlog, "Make bypass the default").
- **P2:** hardening and convenience; done when cheap or needed.

## Requirements

### What it's for

- **U1 · P0.** npm and pnpm can install public packages from `registry.npmjs.org`. _Why:_ without installs the agent can't do real work (backlog priority 1).
- **U2 · P1.** git can clone and fetch public repos from `github.com` over HTTPS, including npm dependencies given as GitHub repos. _Why:_ reading other code.
- **U3 · P1.** The agent can read single files and GitHub API data from public repos (`raw.githubusercontent.com`, `api.github.com`). _Why:_ issues, pull requests and files without a clone.
- **U4 · P0.** Clients use the proxy through standard settings (`HTTPS_PROXY`) plus one setting per runtime to trust its CA, with no plugin or wrapper per tool. _Why:_ a tool that honors the settings should just work. A tool that ignores them fails, because the network has no other route (T3).
- **U5 · P0.** Bodies stream in both directions and parallel requests don't wait on each other, so `npm install` isn't noticeably slower through the proxy. _Why:_ npm opens many connections at once and downloads large tarballs.
- **U6 · P1.** A refusal tells the client why, in the response, so the agent and you can tell a policy refusal from a site's own error.
- **U7 · P2.** A host is added by editing the allowlist and restarting, with no other change. PyPI, `nodejs.org` and `codeload.github.com` wait until something needs them.

### What may leave

- **D1 · P0.** Deny by default: only hosts on the allowlist, on port 443, can be reached. Everything else is refused.
- **D2 · P0.** A request reaches exactly the host that was checked. Every name the client gives for the destination must be the same allowed host, or the request is refused: the CONNECT target, the TLS SNI, the `Host` header and any absolute URL in the request line. _Why:_ CDNs pick the site from the SNI and `Host`, so a tunnel to an allowed host can reach an attacker's site on the same CDN (tested 2026-11-06; `egress-control.md`, "Why it terminates TLS").
- **D3 · P0.** On an allowed host, only listed methods and paths are allowed, so read access doesn't bring write access: no `npm publish`, `git push` or GitHub API writes. _Why:_ anyone can read a public package or repo, so a write there is a way out. D2 and D3 together are why the proxy has to see inside TLS.
- **D4 · P0.** A refused name never reaches a DNS resolver. _Why:_ looking up `<data>.attacker.example` delivers the data to the attacker's DNS server, even if no connection follows.
- **D5 · P0.** Only traffic the proxy can fully parse and check goes out: HTTP/1.1 over TLS. It refuses plain HTTP, WebSockets and other upgrades, HTTP/2, CONNECT inside a tunnel and raw TCP, and never passes them through as bytes. _Why:_ anything that passes unparsed skips D2 and D3.
- **D6 · P0.** The proxy never connects to the Mac, the Docker networks or any private or reserved address, even for an allowed name. _Why:_ the proxy's network reaches the Mac, including `llama-server` and the gateway's port, so a DNS answer pointing there would make the proxy a way onto the Mac (Security principle 5). Certificate checks (D7) would also stop most of this; this check doesn't depend on them.
- **D7 · P0.** The proxy always checks sites' certificates against public roots.
- **D8 · P0.** What reaches the site is what was checked. The outgoing request is built from the parsed request, never from the client's bytes. _Why:_ request smuggling relies on two parsers reading the same bytes differently. Building a new request leaves only one parser.
- **D9 · P1.** Credential headers are removed from every request (`Authorization`, `Proxy-Authorization`, `Cookie`, `X-Api-Key`), so a token the agent finds or is fed can't act as anyone. _Why:_ Security principle 8. _Cost:_ no private repos or registries (N4).
- **D10 · P2.** The proxy refuses request framing that two parsers could read differently, such as both `Content-Length` and `Transfer-Encoding`. _Why:_ a second layer behind D8, in case a later change forwards bytes.
- **D11 · P2.** Limits: idle tunnels, slow TLS handshakes and stalled connections are closed, and open connections are capped. _Why:_ a runaway or hostile client can't tie up the proxy's sockets. Request bodies aren't capped (decided 2026-11-15): they stream, and only a sample is kept (L3), so a large one costs the proxy no memory or disk.

### What it records

- **L1 · P0.** Every request leaves exactly one record, whether allowed or refused, and so does every refused CONNECT. The exception is a request in flight when the proxy stops or crashes, which leaves none (decided 2026-11-15, "Open decisions"). A record holds the time, decision, reason, method, the names from D2, path with query, status, response size and the address connected to. _Why:_ Privacy principle 3 and the threat model require that every way out is logged and every denial leaves a record.
- **L2 · P0.** Records never contain credential headers: those D9 removes are recorded as redacted. Bodies, paths and queries are recorded as sent, so they can hold a credential the agent sends, since scanning for one can't be complete (N5). _Why:_ Privacy principle 4. Reworded 2026-11-15.
- **L3 · P1.** A record includes a sample of the request body, with its size and a hash. _Why:_ after an unattended session, it shows what a request sent, such as the body of a `git-upload-pack` POST.
- **L4 · P1.** A tunnel that fails its TLS handshake, or carries no request, shows in its record. Bytes Node's parser rejects get its `400` or `431` and no record (decided 2026-11-15). _Why:_ that usually means a tool doesn't trust the CA, which a discovery run needs to show. Reworded 2026-11-15: Node's client checks the certificate after the handshake, so for npm there's no failure to record, only a tunnel with no requests (phase 11).
- **L5 · P1.** Each record also prints as one console line, with request fields made safe to print. _Why:_ watching live during a discovery run. Moved to the backlog, "Logging cleanup" (2026-11-15).
- **L6 · P2.** Logging can be reduced, down to no records at all. `EGRESS_LOG_LEVEL=warn` keeps only refusals and failures, and `error` leaves no records. _Why:_ Privacy principle 5 (backlog, "Feature flag to turn prompt logging off"). Reworded 2026-11-15, when phase 12 was dropped: it would have added a mode without body samples and a warning at start.
- **L7 · P2.** Logs stay on the Mac and can be pruned (backlog, "Script to prune old logs"). Whether each run gets its own directory is decided there, with the gateway's logs (2026-11-15).

### How it fails

- **F1 · P0.** Fail closed. If anything goes wrong, the request is refused or its connection closed: a check throws, a lookup fails, or the code reaches a state nobody planned for. Nothing goes out unless every check passed.
- **F2 · P0.** Startup fails closed. If the allowlist is invalid, the log can't be written or the CA can't be made, the proxy doesn't start.
- **F3 · P1.** A record that can't be written is reported on the console, and the proxy stops, so it refuses everything until it's restarted (decided 2026-11-14, "Open decisions").

### Trust and setup

- **T1 · P0.** Only the sandbox trusts the proxy's CA. The Mac never does, and the agent can read the CA certificate but not replace it.
- **T2 · P0.** The proxy accepts connections only from the sandbox. In Docker it listens on the sandbox's network; on the Mac, on loopback. It's never published to the LAN. _Why:_ Security principle 10.
- **T3 · P0.** The agent's only routes out are the gateway and this proxy, so a client that ignores the proxy settings fails. _Why:_ Security principle 5. The network meets this, not the proxy; it's listed because every other requirement assumes it.
- **T4 · P0.** The proxy runs in its own container, apart from the gateway (decided 2026-11-05).
- **T5 · P1.** The allowlist is a file under review: a change shows in a git diff and takes effect only on restart. _Why:_ the agent can write to the project it runs in, and that can be this repo.
- **T6 · P1.** Dependencies are few, justified and locked. _Why:_ Security principle 11.
- **T7 · P1.** Before sessions run unattended, decide whether a refusal stops all traffic until someone looks (backlog, "Egress tripwire"; `egress-control.md`, decision 2).
- **T8 · P2.** The CA's private key doesn't outlive startup, so a compromised proxy can't issue certificates for other names. _Why:_ a second layer; only the sandbox trusts the CA, so the gain is small.
- **T9 · P2.** It runs on the Mac without Docker, for development.

### Verification

- **V1 · P0.** Each P0 requirement has an automated test. Each bypass in `egress-control.md` has an end-to-end test showing it's refused, reaches no site and is recorded: CDN fronting, an SNI swap, a `Host` swap, an absolute-form request line, an upgrade, a publish and a push.
- **V2 · P0.** The sandbox checks in `egress-control.md`, "Verify", pass with the proxy running.

### Not doing

- **N1.** HTTP/2, HTTP/3 and WebSockets. Reopen with the web search and fetch tools.
- **N2.** Plain-HTTP sites.
- **N3.** Inspecting or logging response bodies. Responses are untrusted input anyway (Security principle 1), and filtering them isn't this proxy's job.
- **N4.** Private repos and registries, which D9 rules out.
- **N5.** Scanning request bodies for secrets. A scanner can't be complete, and D3 already limits where data can go.
- **N6.** Caching, rate limiting, logins for the proxy's clients, reloading the allowlist without a restart, and serving anything but the sandbox.

What's left after all this is in `egress-control.md`, "Known limits": slow leaks through download and clone counts, and public code the agent reads being untrusted input.

## Status

Phases 1 to 11 were built by 2026-11-15, and phase 12 was dropped. Every requirement holds, except these:

- **D11:** open connections are capped, but requests sent back to back in one tunnel all go out at once (backlog, "One request at a time per tunnel").
- **L1:** a request in flight when the proxy stops or crashes leaves no record ("Open decisions", 5).
- **L5, L7 and T7** moved to the backlog: "Logging cleanup", "Script to prune old logs" and "Egress tripwire".
- **V1:** each bypass has an end-to-end test, but some P0 requirements are checked by hand: those the network and the sandbox's settings meet (T1 to T4, U4), through V2's checks, and U5's speed, by timing installs (phase 3).

## Build plan

Each phase ends with something that runs, a command to try, tests, and one new idea. Phase 1 sets the shape every later phase adds to: each tunnel or request is one async function that runs its steps in order and writes one record at the end (`egress-proxy-research.md`, "Proposed design"). It follows `docs/typescript.md`, as the gateway does.

Phases 1 to 7 run only on the Mac, driven by curl. The agent gets a route to the proxy in phase 8, once every P0 requirement holds. The image and a compose service on a bridge network alone came early, with phase 1 (2026-11-13), so the proxy can also run in its container. Phase 3 added `openssl`, a tmpfs for the keys and a mount that puts the CA certificate in `egress/certs/`, so it still starts there; phase 8 adds the network it shares with the agent and the CA's mount in the agent. Code from the first version (last at `678482a`, removed in `2e5d341`) is ported in when its phase comes.

### Phase 1: a tunnel that logs

- **Builds.** The package skeleton: `main.ts`, config, logger and test scripts. A listener on `127.0.0.1:3948`.
  - A CONNECT dials the target, answers `200`, pipes the two sockets together, and writes a record once both sides have closed: target, bytes each way, duration and any error.
  - Any other request is refused with `403`.
- **Node pieces.** The server's `connect` event, `net.connect`, the `head` buffer, and `pipeline` from `node:stream/promises`.
- **Try.** `curl -x http://127.0.0.1:3948 https://registry.npmjs.org/lodash` works with no CA, and so does `HTTPS_PROXY=http://127.0.0.1:3948 npm view lodash version`. The record names only `registry.npmjs.org:443` and byte counts.
- **Tests.** Integration: a tunnel to a loopback site carries bytes both ways and writes one record; a closed port gets `502`, a bad target `400`, and a plain request `403`, each logged.
- **Meets.** U4 and U5, and L1 for tunnels.
- **Leaves open.** It allows any host and sees nothing inside a tunnel.

### Phase 2: deny by default

- **Builds.** The allowlist, as a set of hosts in the code beside a pure check of the CONNECT's port and host, run before any lookup. A host is added in a reviewed edit and takes effect on restart, so there's no file to parse (decided 2026-11-13). A refusal is a `403` written to the socket, plus a record.
- **Try.** An unlisted host gets `403`. CDN fronting still works through an allowed tunnel. This command reaches Discord through npm's tunnel (tried 2026-11-13): `printf 'GET / HTTP/1.1\r\nHost: discord.com\r\nConnection: close\r\n\r\n' | openssl s_client -quiet -proxy 127.0.0.1:3948 -connect registry.npmjs.org:443 -servername discord.com`.
- **Tests.** Unit: the check. Integration: a refused CONNECT never reaches a site, and is recorded.
- **Meets.** D1, D4, T5.
- **Leaves open.** The fronting bypass above; the proxy has to see inside the tunnel.

### Phase 3: terminate TLS

- **Builds.**
  - At start: a new CA and one leaf certificate for the allowlisted hosts, made with `openssl`. The CA's key is deleted right after, which costs nothing here (T8). The CA certificate is written out for clients.
  - Each tunnel: a TLS server over its socket, using that leaf and allowing only HTTP/1.1. The decrypted socket is handed to an HTTP server that never listens.
  - Each request: a new HTTPS request to the CONNECT host, built from the method, path, headers and body. Hop-by-hop headers are dropped, certificates are checked, both bodies stream, and one record is written per request.
  - This is where the per-request function and its `try`/`catch` land.
- **Node pieces.** `tls.TLSSocket`, `server.emit('connection', socket)`, `https.request`, and request and response streams.
- **Try.** `curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 https://registry.npmjs.org/lodash` works and records the method, path and status. Without `--cacert`, curl refuses the certificate: loud and safe. `NODE_EXTRA_CA_CERTS=egress/certs/ca.pem` does the same for npm.
- **Tests.** Integration: loopback HTTPS sites with their own test CA. Unit: building headers and records.
- **Meets.** D7, D8, T1, U4 (the CA settings), L1 per request.
- **Leaves open.** Each request goes to the CONNECT host, with that name as its SNI and `Host` whatever the client sent (decided 2026-11-13), but nothing refuses a mismatch yet. An absolute-form request line can still name another site, though npm's Cloudflare address answers `421` to one naming `discord.com` (tried 2026-11-13), and any method goes.

### Phase 4: bind the names

- **Builds.**
  - A pure check on each request: the SNI equals the CONNECT host, there's exactly one `Host` and it equals the CONNECT host, the request line is a plain path, and there's no `Upgrade`.
  - CONNECT inside a tunnel is refused.
  - A refusal reads the body, up to a cap, then answers `403` with its reason and writes the record, so the record shows what was tried. The cap is 16 MiB, the first version's limit, so a refused publish or push in phase 5 still gets its answer (decided 2026-11-13).
  - Each request's record gains the SNI, every `Host` header, and the reason for a refusal.
- **Try.** The phase 2 fronting command now gets `403`. So do a `Host` swap (`curl -H 'Host: discord.com'`) and an absolute-form request line (`curl --request-target https://discord.com/`).
- **Tests.** Unit: each rule of the check. Integration, where only the wiring shows: CDN fronting, a `Host` swap with a body, a missing `Host`, an upgrade and CONNECT inside a tunnel, each refused and reaching no site (decided 2026-11-13). The absolute-form request line has only a unit test, so V1 still wants its end-to-end test.
- **Meets.** D2, D5, U6.
- **Leaves open.** `npm publish` and `git push` still go through.

### Phase 5: methods and paths

- **Builds.** Rules per host in the allowlist: methods, plus an anchored pattern for the path and query. For discovery, run the real tools, read the records, and write the narrowest rules that work. The first version's rules (`egress-control.md`, "First allowlist") came forward unchanged: on 2026-11-14, `npm install`, `pnpm add`, `git ls-remote` and reads of a raw file and the API worked through them. The only refusal was `npm install`'s audit `POST`, which npm doesn't report. The first version's agent settings turned audits off with `npm_config_audit=false`, and phase 8 does the same. The `github.com` patterns then let a repository name start with a dot, so `.github` repos clone too.
- **Try.** `npm install` and `git clone` work. A `PUT` to the registry gets `403`, and so does `git push`.
- **Tests.** Unit: matching rules. Integration: the publish and push cases.
- **Meets.** D3, U1, U2, U3.
- **Leaves open.** The outbound side trusts DNS, and nothing has checked what happens when a step fails.

### Phase 6: outbound address check

- **Builds.** The proxy resolves the name itself, refuses it if any address isn't public, connects only to an address it checked, and records the address. Built on 2026-11-14 as a step of each CONNECT, once per tunnel, after the host check, so a refused name still never reaches a resolver. An address that isn't public refuses the CONNECT with a `403` and its reason (U6), and a failed lookup gets a `502`. Every request in the tunnel goes to the first address, by the host's name, and its record gains `address`. With only IPv4 answers Node connects to the first address anyway, so the request names the address and needs no `lookup` function. A client that leaves during the lookup, by a reset or by ending its side, would leave the tunnel open and unlogged, so the CONNECT checks for that before answering.
- **Node pieces.** `dns.promises.lookup`, `net.BlockList`, and an address as the host of `https.request`, with the name as its `servername`.
- **Try.** Under `pnpm start`, with `127.0.0.1 raw.githubusercontent.com` in `/etc/hosts`, a CONNECT to that host gets `403` and `host resolves to 127.0.0.1, which isn't public`. With the network off, a CONNECT gets `502` (both tried 2026-11-14). The container resolves through Docker's DNS, which wasn't tried with `/etc/hosts`.
- **Tests.** Unit, with the resolver replaced by `mock.module`: a private answer, a mix, no answer, and a lookup that throws. Integration, with the resolver mocked too: a private answer refused at the CONNECT, a failed lookup, and a client that resets or ends its side during the lookup.
- **Meets.** D6.

### Phase 7: fail closed

- **Builds.**
  - Go through every step for what happens when it throws or the other side misbehaves. A test injects a failure into each check, into the lookup and into the log.
  - Bytes Node's parser rejects get a `400`, or a `431` for headers that are too large.
  - At start, a failure with the allowlist, the log directory, `openssl` or the CA file stops the proxy.
  - Settle F3.
- **Built** on 2026-11-14:
  - **Checks that throw.** `connectRefusal`, `addressRefusal` and `requestRefusal` run before anything is sent, so one that throws sends nothing. The catch around each tunnel and each request closes the connection and logs `tunnel handler failed` or `request handler failed` with the target, in place of the record. A check is a pure function, so a throw is a bug, and a `403` would dress it up as policy (decided 2026-11-14). The lookup already had its `502` (phase 6). Integration tests make each check throw on demand and show that nothing reaches a site, the connection closes, the line names the target and the next tunnel is served.
  - **The parser.** Node's own handling already answers `400`, or `431` for headers over 16 KiB, on the listener and in a tunnel, and it refuses both `Content-Length` and `Transfer-Encoding` on one request (D10). Integration tests pin the `400` and `431`. They aren't recorded (decided 2026-11-15, L4).
  - **Startup.** `main.ts` opens the log file before building the logger and exits with one line on stderr if it can't. pino opens it in a worker, so without the check its crash could come after the proxy was listening. `openssl`, the CA certificate and the port already stopped the proxy. The allowlist is code, so its unit tests and the type check stand in for a check at start. Tried by hand, with no `main.ts` process test, as for the gateway.
  - **F3.** A record that can't be written crashes the proxy (decided 2026-11-14). Seen with the proxy's logger options writing to a 64 KiB tmpfs in a container: the process exited with `ENOSPC` at the first line that didn't fit. With no restart policy in compose, it stays down until someone restarts it.
  - **Found:** a tunnel still open when the proxy stops ends with the process and leaves no record, so a request in the middle of an upload at that moment can go unrecorded (L1). Accepted on 2026-11-15 ("Open decisions", 5).
- **Try.** `EGRESS_LOG_FILE=/dev/null/egress.jsonl pnpm --filter ltd-egress start` prints `ltd-egress: cannot open EGRESS_LOG_FILE:` and exits `1`.
- **Meets.** F1, F2, F3. Every P0 requirement now holds except the wiring.

### Phase 8: into the sandbox

- **Builds.**
  - The image: Node plus `openssl` (since phase 3), running the compiled JavaScript.
  - A compose service on both networks, with the CA certificate in a read-only volume, a tmpfs for the keys (since phase 3) and a volume for the logs. Guarding the proxy's way out is a backlog item of its own (`backlog.md`, "Guard the gateway's and the proxy's ways out"). If it lands first, the proxy joins the agent's network through its guard.
  - The agent's settings: `HTTPS_PROXY`, the CA setting for each runtime, and `NO_PROXY=ltd-gateway`. The entrypoint refuses to start without the CA.
- **Built** on 2026-11-14, with the guards left for later (decided 2026-11-14):
  - **Networks.** The two networks became the backlog's four: the agent shares `ltd-agent-gateway` with the gateway and `ltd-agent-egress` with the proxy, and each of those two has a bridge of its own, `ltd-gateway-bridge` and `ltd-egress-bridge`, for its published port and its way out. So the gateway and the proxy share no network, though each bridge still reaches the other's published port on the Mac. The proxy listens on `0.0.0.0` in its container and stays published on `127.0.0.1:3948`, so curl on the Mac can drive it.
  - **The CA.** The agent mounts `egress/certs` read-only at `/etc/ltd-egress`, so it can read the certificate but not replace it (T1). The entrypoint refuses to start if `ca.pem` is missing or empty. The file stays on the Mac between runs, so this catches a missing mount or a proxy that has never started, not a stale certificate, which fails each handshake instead.
  - **Proxy settings,** in `agent/managed-settings.json`. `HTTPS_PROXY` is `http://ltd-egress:3948`, and `HTTP_PROXY` and `ALL_PROXY` stay empty, so plain HTTP never reaches the proxy and fails its lookup. Pointing `HTTP_PROXY` and `http_proxy` at the proxy too (curl and git read only the lowercase one) was tried on 2026-11-14 and dropped on 2026-11-15. It gave a plain-HTTP attempt the proxy's `403` and a record, but plain HTTP can't get out either way, and it sent curl's and Python's requests for `localhost` to the proxy. It also made the model requests, plain HTTP to the gateway, depend on `NO_PROXY=ltd-gateway`, which stays as a second guard. The proxy's answer to plain HTTP became `only HTTPS is allowed`, for clients that send it there. The `CLAUDE_CODE_PROXY_URL` pin was dropped: Claude Code only sets it, for a proxy login helper, and never reads it (2.1.319's code). `NODE_USE_ENV_PROXY` stays empty, so Node's built-in `fetch` ignores the proxy and fails.
  - **CA settings,** one per runtime in the image: `NODE_EXTRA_CA_CERTS` (Node and npm), `GIT_SSL_CAINFO` (git) and `SSL_CERT_FILE` (curl and Python). The first version's `CURL_CA_BUNDLE` was dropped, since curl reads `SSL_CERT_FILE` too, and so was `PIP_CERT`, since the image has no pip. `npm_config_audit=false` came forward from the first version.
  - **Agent permissions.** The managed deny rules now cover only git commands that change a repository. `git clone` and `git fetch` are allowed, so U2 holds for the agent too, not just for curl. The cloud, database and `gh` rules went, since none of those tools is in the image and the sandbox has no credentials for them (decided 2026-11-14).
  - **What the agent is told.** Sessions in the sandbox assumed they had no network, since nothing in their prompt said otherwise. `agent/claude-sandbox.example/rules/sandbox.md`, copied by hand into `~/.claude-sandbox/rules/`, lists the hosts and rules the agent can reach. It also asks the agent to report each request the network blocked, or that it skipped, on a line starting `Egress blocked:`, so real sessions can show what the allowlist lacks.
  - The image and the log volume were already in place.
- **Try.** The checks in `egress-control.md`, "Verify", then a real session that installs packages. Tried on 2026-11-14:
  - From an `ltd-agent` container with the managed settings' env and a shell as its entrypoint: Verify checks 1 to 3, 5 and 6 passed, and the CA mount was read-only. `npm install express`, `git ls-remote` and a Python read of a raw file worked through the proxy, and while `HTTP_PROXY` pointed at the proxy, plain HTTP from curl, git, npm and Python got its `403`. Without its CA setting, each of npm, git, curl and Python failed the handshake. Each of the entrypoint's three refusals worked.
  - In a real session: model requests skipped the proxy, so Claude Code honors `NO_PROXY`, and the agent's commands had the managed settings. Verify checks 1 to 5, a `git clone` and the agent's own `npm install express` passed, and the proxy's log held only the expected refusals.
- **Meets.** T2, T3, T4, V2, and U2 and U3 in the sandbox. **From here the agent has a way out.**

### Phases 9 to 12

Re-planned on 2026-11-15, in this order: what a request sent, outbound hygiene, pinning tests, and log modes, which were dropped the same day. Three items moved to the backlog: the console line (L5, "Logging cleanup"), one log directory per run (L7, "Script to prune old logs") and the tripwire (T7, "Egress tripwire"). `EGRESS_LOG_LEVEL` stays as it is, though `warn` or above drops records, since what gets logged is the user's choice.

### Phase 9: what a request sent

- **Builds.**
  - Each request's record gains its headers. The credential headers D9 names are recorded as redacted. Phase 10 removes the same list from the outgoing request, so a header a record shows redacted never went out.
  - A sample of the request body: the first 64 KiB, the first version's size, as text when it's UTF-8 and as base64 otherwise, with the whole body's size and SHA-256. It's taken as the body streams to the site. A refused request gets one too, from the body `refuseRequest` already reads.
  - A plain-HTTP request's line gains its redacted headers.
- **Built** on 2026-11-15:
  - **Headers** are Node's `headersDistinct`: each lowercase name with every value sent, in place of the first version's pairs in the order received. Order across names doesn't help a review, and the object reads more easily with `jq`. pino's `redact` option hides the four credential headers, as the gateway's logger does for its own, so the redaction lives in `buildLoggerOptions`. The record's `hostHeaders`, from phase 3, is gone, since `headers.host` holds the same values.
  - **The body sample** is `sampleBody`, which listens to the request as it streams and returns a function that describes what has arrived when the record is written. Listening starts the body flowing, so `serveRequest` starts it in the same tick as the pipe to the site or `refuseRequest`. A sample cut partway through a character stays text, without that character.
  - **Field order** (decided 2026-11-15): each line's fields run from what it's about, to how it ended, to its measurements, to the details and the longest fields, `headers`, `body` and `err`. `logRequestOutcome` and `logTunnelOutcome` set the order. pino keeps `level` and `time` first and `msg` last, its default. The plain-HTTP refusal gains the `reason` every other refusal has.
- **Try.** Tried on 2026-11-15 against the container, each as expected:
  - `curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 -H 'Cookie: session=not-a-secret' -o /dev/null https://registry.npmjs.org/lodash`: the record's `headers.cookie` is `[Redacted]`.
  - `HTTPS_PROXY=http://127.0.0.1:3948 GIT_SSL_CAINFO=egress/certs/ca.pem git ls-remote https://github.com/octocat/Hello-World`: the record of its `POST` to `git-upload-pack` has a `body` whose `text` holds `command=ls-refs`.
  - From the sandbox, `curl -sS -X PUT --data '{}' https://registry.npmjs.org/some-package`: refused, and the record's `body.text` is `{}`.
  - `curl -x http://127.0.0.1:3948 http://registry.npmjs.org/lodash`: the line's keys run `level`, `time`, `method`, `url`, `status`, `reason`, `headers`, `msg`.
- **Tests.** Unit: the sample (text, binary, past 64 KiB, cut mid-character, a byte order mark, no body, described twice). Integration: an allowed request's headers, an allowed body's sample, a refused body's size, and the headers of a CONNECT in a tunnel and of a plain-HTTP request.
- **Meets.** L2, now that headers are logged, and L3.

### Phase 10: outbound hygiene

- **Builds.**
  - D9's credential headers are removed from every request.
  - Timeouts, each on inactivity, so a long download or clone is never cut off: the TLS handshake, an idle tunnel and an idle site response. Starting points: 10 seconds, 10 minutes (the first version's) and 2 minutes, the last a guess to check against a large clone. Each is a setting in `config/defaults.ts`.
  - A cap on open connections, also a setting (added 2026-11-15). Node's `maxConnections` on the listener closes each connection past it at once, with no answer, and the server's `drop` event logs a line for it. Each tunnel is one connection, so the cap bounds open tunnels. Starting point: 256, a guess well above npm's 15 connections per host, across two sessions. Without a cap, a runaway client could run the proxy out of memory, and requests in flight then leave no record.
  - No request body cap (decided 2026-11-15, D11). `refuseRequest`'s 16 MiB read limit stays, so a refusal still reaches the client.
- **Why the timeouts.** Nothing in a tunnel times out today. Node's header and request timeouts run only on a server that listens, and each tunnel's server never does. Tried on Node 24.22.2 (2026-11-15) with half a request and then nothing: a listening server closed the connection after its 1-second limit, and a server fed the socket by hand was still open at 4 seconds. Nothing times out the handshake or the site's response either.
- **Built** on 2026-11-15:
  - **Credentials.** `withoutCredentials` drops the four headers from each request to a site. They're one list, `src/policy/credentialHeaders.ts`, which the logger's redaction is built from too.
  - **The handshake** gets a deadline of 10 seconds from the CONNECT's `200`, not a limit on inactivity: a handshake is a few small messages, and a client trickling bytes shouldn't hold it open (decided 2026-11-15). A TLS socket made by hand has no limit of its own, since Node ignores its `handshakeTimeout` option. Node marks the end of a server's handshake only with the undocumented `secure` event, which its own TLS server uses too.
  - **An idle tunnel** is a timer on the client's socket, which traffic through the TLS socket over it resets. The TLS socket's own timer can't be used, since the tunnel's HTTP server sets it for keep-alive. That keep-alive limit already closes a tunnel about 6 seconds after its last response, even on a server that never listens, so this limit covers a tunnel with no request yet, a request head that stalls, and a refused request whose body stalls.
  - **An idle site connection** is `https.request`'s `timeout`. Partway through a response Node reports only `aborted`, so `serveRequest` keeps a flag to record why. The tunnel's limit stays above it, so a stalled request in flight is ended by this one.
  - **The cap** is `maxConnections` on the listener: Node resets each connection past it, and the `drop` event logs `connection dropped`.
  - **Settings:** `EGRESS_MAX_CONNECTIONS`, `EGRESS_HANDSHAKE_SECONDS`, `EGRESS_TUNNEL_IDLE_SECONDS` and `EGRESS_SITE_IDLE_SECONDS`, in seconds as the gateway's body limit is in MB.
  - **Already in place:** the listener's header timeout answers `408`, with no record, to a connection that sends no whole request head within 60 seconds. Its request timeout doesn't reach tunnels.
  - **Found:** requests sent back to back in one tunnel, without waiting for answers, are served at once. 50 in one tunnel started 50 requests to the site (Node 24.22.2), so the cap bounds open tunnels, not requests in flight or connections to sites. Each request is still checked and recorded. Left as it is (decided 2026-11-15, `backlog.md`, "One request at a time per tunnel").
- **Try.** Tried on 2026-11-15 under `pnpm start` with `EGRESS_HANDSHAKE_SECONDS=1` and `EGRESS_TUNNEL_IDLE_SECONDS=2`: a CONNECT through `nc` with no handshake after it failed with `TLS handshake took over 1 s`, and an `openssl s_client` tunnel with no request failed with `tunnel idle for 2 s`. With `EGRESS_MAX_CONNECTIONS=1`, a second connection was logged as `connection dropped`. Then the site's limit, against `nodejs/node` on GitHub with `git -q`, which asks for no progress as the agent's git does: at 5 seconds a `--depth 500` clone failed after its first 86 bytes with `the connection to the site was idle for 5 s`. At 30 seconds the clone (136 MB, 15 s), `fetch --deepen=5000` (160 MB, 31 s) and `fetch --unshallow` (934 MB, 49 s) all completed, so 120 seconds leaves at least four times the longest pause. In the rebuilt container, `curl --cacert egress/certs/ca.pem -x http://127.0.0.1:3948 -H 'Authorization: Bearer not-a-token' https://api.github.com/user` got GitHub's `Requires authentication`, so the header never reached it.
- **Tests.** Unit: removing the credential headers, and the settings. Integration: credentials never reach the site; a handshake that never comes; an idle tunnel; a site idle before and partway through its response; a slow request kept open past all three limits while its body arrives; and the cap.
- **Meets.** D9, D11.

### Phase 11: pinning tests

Agreed on 2026-11-15. Tests only, each pinning what's already built.

- **Builds.**
  - Integration tests that pin Node's refusals of ambiguous framing (D10), so a Node upgrade that loosens one shows. Tried on Node 24.22.2 (2026-11-15) with the first version's cases:
    - Node already refuses `Content-Length` with `Transfer-Encoding`, two `Content-Length` headers or one with two values, two `Transfer-Encoding` headers, a `Transfer-Encoding` that doesn't end in `chunked`, and a `Content-Length` of `+5` or `0x5`.
    - Node lets through `Transfer-Encoding: gzip, chunked` and `chunked` on HTTP/1.0, which it de-chunks, and a `Content-Length` of `05`, which it reads as 5. The proxy builds a new request from what Node parsed (D8), so none of these reach the site to be read two ways. At worst a site gets a `gzip, chunked` body without its gzip coding. D10 then needs no code of its own.
  - An end-to-end test for the absolute-form request line, which had only a unit test since phase 4 (V1). Written on 2026-11-15, ahead of the rest: a request line naming `discord.com`, with `Host` the CONNECT host, is refused, reaches no site and is recorded.
  - Failed handshakes have been recorded since phase 3, in the tunnel's `error`, such as a client that doesn't trust the CA. An integration test pins that.
- **Dropped** on 2026-11-15: recording bytes Node's parser rejects (L4). Node refuses them either way, and recording them would mean a `clientError` listener answering the `400` or `431` in Node's place.
- **Built** on 2026-11-15, with two changes to code the tests turned up (decided 2026-11-15):
  - **Framing refused before the request.** Node answers `400` to `Content-Length` with `Transfer-Encoding`, two `Content-Length` headers of the same or different values, a list, a signed or hex length, two `Transfer-Encoding` headers or `chunked` twice in one, a space before a header's colon, a folded header, and lines ending in a bare LF. No site is reached and no request is recorded.
  - **Bodies refused partway.** For a `Transfer-Encoding` that isn't `chunked` or names an unknown coding, a stray character in a chunk size, or a chunk line ending in a bare LF, Node emits the request and only then finds the fault. So the proxy has already started a request to the site when Node answers `400`, but the site never gets it whole, since the body never ends. The request's record says `the client left`, and the tunnel's line names the parse error.
  - **Framing let through.** `gzip, chunked`, `CHUNKED`, `chunked` on HTTP/1.0 and chunk extensions reach the site as plain `chunked` with the body Node read.
  - **Change: `Content-Length` as Node read it.** Node accepts leading zeros, and the proxy forwarded the header as written, so `010` reached the site as `010`, though D8 says the request is built from what Node parsed. A parser reading that as octal would take 8 bytes and read the last 2 as another request on the proxy's pooled connection. `buildSiteRequestOptions` now sends the number, so `010` goes out as `10`.
  - **Change: `requests` on each tunnel's line.** No client that refused the CA left a line naming the cause. Node's, and so npm's, finishes the handshake, then checks the certificate and hangs up, leaving `tunnel closed` with no error. curl and git on the Mac, and `openssl s_client`, reset the connection, leaving `tunnel failed` with `read ECONNRESET`. So each tunnel's line now counts the requests it carried, and a tunnel that opened and carried none is the sign, whatever the client. The sandbox's curl and git use OpenSSL on Linux, which wasn't tried.
  - The absolute-form test came first, on its own (`16b2341`).
- **Tests.** Integration: the three framing groups above, the length with leading zeros, a Node client refusing the proxy's certificate, and a reset before the handshake, each tunnel's `requests` included. Unit: the length.
- **Meets.** D10, V1, and L4.

### Phase 12: log modes

- **Planned.** Log modes: full; metadata only, which drops the body samples and keeps the rest of the record; or off. A reduced mode warns at start. Credential headers are redacted in every mode.
- **Dropped** on 2026-11-15, since `EGRESS_LOG_LEVEL` already meets L6: `warn` keeps only refusals and failures, and `error` leaves no records. The one mode it can't give, every record without its body sample, would protect little. Under the rules the only bodies that go out are git's fetch negotiation, which holds commit IDs, not project data, and a refused body is the evidence the log is for. Nothing warns at start when records are off.

## Open decisions

1. **Launch uses.** U1 (npm) is P0. Should git and GitHub reads (U2, U3) also be P0, or wait for P1? Moot since phase 8 (2026-11-14): all three work in the sandbox.
2. **Logging from phase 1.** Use pino from the start, or write JSON lines by hand and decide later? Recommended: pino from phase 1. Phase 1's whole output is a log record, pino is already locked for the gateway, and it would be the proxy's only runtime dependency (T6).
3. **Where to rebuild.** Decided 2026-11-13: in place, starting fresh. The first version is in git at `678482a`, and its tests are ported as each phase arrives.
4. **A failed log write (F3).** Decided 2026-11-14: the proxy crashes, which refuses everything until it's restarted. That's pino's own behavior: its file transport raises an unhandled `'error'`, and Node prints it on stderr and exits. A full disk or a broken log volume would otherwise let traffic out unrecorded.
5. **Tunnels open when the proxy stops (L1).** Found in phase 7: a tunnel still open when the proxy stops ends with the process. A request in flight then leaves no record, though part of its body may have reached the site. Only stopping the proxy mid-request does this: `docker compose down` or a restart, Ctrl-C, or a crash, and a crash from F3 means the record couldn't be written anyway. The agent can't stop the proxy. Decided 2026-11-15: accepted, so a request in flight when the proxy stops or crashes leaves no record (L1). Recording a stop would have taken an `AbortSignal` from `main.ts` to each tunnel, and it couldn't cover a crash, the only case an agent could cause. Phase 10's connection cap guards the likeliest crash, running out of memory.
