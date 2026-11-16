# Backlog

## Priorities

Ranked 2026-11-05 against `principles.md`. Details are in the items below.

1. **Egress allowlist.** Without it the agent can't install packages, so it can't do real work, and it's how web traffic gets logged. The agent installs through it, and "Egress tripwire" remains before sessions run unattended.
2. **48 GB server sizing** ("Server sizing"). A stated principle, and it needs no monitor data. Test it on a real 48 GB Mac.
3. **Make gitignored writes visible** ("The agent can write files git doesn't show"). This blocks "Make bypass the default". Its `node_modules` volume needed installs in the container, which now work.
4. **Log controls** ("Feature flag to turn prompt logging off", "Script to prune old logs", "Logging cleanup"). Opting out is a must in the principles. The egress proxy's logs have theirs, `EGRESS_LOG_LEVEL`.
5. **Tests and CI for the gateway** ("Tests and CI for the boundary"). Its hardening half, the body limit, landed 2026-11-08.
6. **Make bypass the default.** The goal of Security principle 9. It follows priority 5 because nobody watches an unattended session.
7. **`ltd` CLI.** After the egress proxy (decided 2026-11-05). Nothing is blocked on it, but the slot size is set in two places until it lands ("Server sizing").
8. **Container limits.** It needs monitor data from real work, so it follows the allowlist.
9. **Per-project Node versions.** Pick the design during priority 1, since one option needs an allowlist entry.
10. **Cache and prompt work.** The open issues on tool-call rewrites, message order, compaction and checkpoints each cost seconds. Compaction matters more with the smaller slots of a 48 GB Mac.
11. **Housekeeping** ("Follow Claude Code's stable tag", "Advisory checks", "Prompt tuning", "TS dev tooling", "Move the gateway and llama-server ports").

Later: a second enforcement layer, and the web search and fetch tools (`egress-control.md`).

## Open issues

### Claude Code rewrites tool calls in the history, so the end of the cache stops matching

Seen with Claude Code 2.1.316 and qwen3.6 on 2026-11-02, in 5 of 33 requests of an edit loop. The KV cache holds each tool call as the model generated it, but Claude Code adds `"replace_all": false` to Edit calls and reorders their keys, and strips a leading `cd <working directory> &&` from Bash calls. The rest of that turn is processed again: about 100–350 tokens per affected request, or ~0.5–2 s per tool loop on qwen3.6 and roughly 4× that on qwen3.8. It never spreads to earlier history. To see it, run `CACHE_DEBUG=1 model/serve.sh` and look for `old:`/`new:` lines whose `|` falls inside a `<tool_call>`.

**Possible fix:** a second gateway rule that records each tool call's input as generated, keyed by `tool_use` ID, and swaps it back into later requests. About 60–80 lines plus tests, with a switch to turn it off. The gateway would keep state, and the model's history would show the call as it wrote it rather than as Claude Code ran it. A stateless "drop `replace_all: false`" rule would break cases where the model writes that default itself. Worth doing when working on qwen3.8, or in long loops with large edits.

### llama-server puts a message's text before its tool results

When a user message holds tool results and text, llama-server's Anthropic converter emits the text first, so the model sees them in the wrong order. Seen with Claude Code's compaction instruction, which is appended after the last tool results: about 1.6k tokens were redone. Next step: measure how often it happens in normal turns, then decide whether a gateway rule is worth it. Mapping requests in the gateway would fix it at the source ("Map Claude Code's requests to OpenAI chat completions in the gateway").

### Compaction re-attaches files the agent had read

After compacting, Claude Code re-sends the files the agent had read, as a system entry after the next user message: ~15k of the ~20.8k tokens processed in the first request after compaction (about 9.5 s on qwen3.6, ~40 s on qwen3.8). Next step: look for a Claude Code setting that controls it, and weigh the cost against the context it restores.

### Gateway logs grow with the square of session length

At `GATEWAY_LOG_LEVEL=trace`, each request's body is logged whole, and again as forwarded when the system message rewrite changed it, so a long session writes the conversation again on every turn. The first gateway's `debug` records, which also held the response, measured 55 KB at the start, ~270 KB by request 8, and roughly 100 MB for a few hundred requests at ~100k tokens. Nothing caps the disk used, since the log isn't rotated. Next step: store each request as a delta from the previous one.

### A rebinding page can pass the gateway's Host check as `ltd-gateway`

Found in review 2026-11-08, untested. The Host check (`gateway/src/guards/rejectUnknownHosts.ts`) allows `ltd-gateway`, the name the agent uses on `ltd-agent-gateway`. On the Mac, that name goes to whatever DNS server the network provides, so on a hostile network a page could load from `http://ltd-gateway:9930`, rebind the name to 127.0.0.1, and reach the model through the published port with the public placeholder. It needs control of DNS, browsers' local-network protections may block it, and it gains only use of the model through `/anthropic/v1/messages`. Next step: allow `ltd-gateway` only on connections from `ltd-agent-gateway`, or give the agent a name under `.localhost`, which browsers resolve only to loopback; check that either works with Docker's DNS.

### A late upstream error might crash the gateway

Found in review 2026-11-13, untested. `requestUpstream` (`gateway/src/upstream/requestUpstream.ts`) listens for the upstream request's `'error'` only through `once(outgoing, 'response')`, so no listener is left once the response has started. If llama-server's connection fails mid-stream and Node emits that error on the request, nothing listens for it, and an unheard `'error'` crashes the process. The egress proxy keeps a listener on its site request for its whole life for this reason (`egress/src/request/sendToSite.ts`). Next step: reproduce it with a fake upstream that resets mid-response; if the gateway crashes, keep an `'error'` listener on the request until it closes.

### A session can fill the disk through the egress log

Found in review 2026-11-15. Each refused request is logged with all its headers and a 64 KiB body sample, both to `logs/egress/egress.jsonl` on the Mac and to Docker's log of the container, and nothing limits the size or rate of either. A session that sends `PUT` after `PUT`, each with a 15 KB header and a 64 KiB binary body, writes about 103 KB per refusal: about 133 MB/s with the client and the proxy in one process on the Mac. The container's rate is unmeasured. Allowed requests are logged with their headers too, up to 16 KiB each, so limiting refusals alone doesn't bound it. Once the disk is full the proxy stops (`egress/README.md`, "Failures"), and `compose.yaml` gives it no restart policy, so both sessions lose the web until someone restarts it. Nothing leaks, but the Mac runs short of disk.

**Options:**

- A latch or rate limit on refusals ("Egress tripwire"), which bounds the largest records.
- Smaller records: a shorter body sample on refusals, and long header values cut short.
- A size limit on the log file, past which the proxy stops before the disk is full.
- Size limits on Docker's log in `compose.yaml` (`logging: { driver: json-file, options: { max-size, max-file } }`), which cap only the container's copy.

Next step: decide this with "Egress tripwire".

### Node answers an unknown `Expect` with `417`, and the request leaves no record

Found in review 2026-11-15. When a request's `Expect` isn't `100-continue`, Node answers `417` itself unless something listens for `checkExpectation`, and neither the proxy's server nor a tunnel's does (`egress/src/server/buildProxyServer.ts`, `egress/src/tunnel/runTunnel.ts`). Nothing reaches the site, but the request never reaches `serveRequest`, so it gets no `request refused` line and the tunnel's `requests` count leaves it out. An agent could try a `PUT` publish this way without a record, and a tripwire would miss it ("Egress tripwire"). Reproduced over loopback: a `PUT` with `Expect: x` got `417`, and the only line was for the next request in the tunnel. Next step: listen for `checkExpectation` on both servers and refuse the request through the usual path, with a reason such as `Expect not supported`, added to the README's list.

### A body sent after an early response isn't counted in its line, and can stall its tunnel

Found in review 2026-11-15. A request's line is written once its response ends, but if the site answered before reading the whole body, `req.pipe(siteRequest)` in `egress/src/request/sendToSite.ts` keeps sending, so the line's `body.size` and `sha256` cover less than went out. Reproduced over loopback: a 4 MiB `POST` to a site that answered at once logged 65,536 bytes while the site received 131,072. Only `git-upload-pack` takes a body, and an attacker can't read what it's sent, so this is a gap in the record, not a way out.

Found in review 2026-11-16: when that site keeps its connection open, the tunnel stalls too. Node's HTTP client stops listening for the socket's `'drain'` once a response has ended, so a pipe that was waiting for it never resumes. The rest of the body is never read, the next request in the tunnel gets no answer, and the tunnel stays until its idle limit ends it as `tunnel idle for 600 s`. Reproduced over loopback with an 8 MiB `POST`: the site received 196,608 bytes and the client's next request went unanswered. A site that closes its connection after the early answer doesn't stall the tunnel.

Next step: when the response ends before the body has, either write the line once the body has ended too, or stop sending and close the tunnel after the response. Only the second also ends the stall.

### Slash-command output goes into the model's context with terminal color codes

`/context` and other slash commands are recorded in the next user message with their ANSI escape codes, which wastes tokens. Small; strip the codes only if it turns out to matter.

### qwen3.8-flash sometimes calls Edit with an empty path

Seen 2026-11-12 with Claude Code 2.1.319 and qwen3.8-flash: 2 of the 5 Edit calls it has made in sandbox sessions had `"file_path": ""`, though its thinking had just named the file. None of its 88 Read and Write calls did, and qwen3.6 hasn't called Edit in a sandbox session yet. Claude Code doesn't reject an empty path. It resolves it to the working directory and fails with `EISDIR: illegal operation on a directory, read`, so neither the call nor the error shows a path. Both times the model retried with the full path within 25 s and the edit went through, so it costs a turn rather than blocking. The gateway passes the response through unchanged, so the empty string came from llama-server. The run's logs can't tell whether the model wrote it or llama-server's tool-call parser lost the value: the prompt logs show the call as Claude Code sent it back, and logging responses in the gateway ("Log responses at `trace`") would show only the parser's output. Next step: reproduce with `CACHE_DEBUG=1 model/serve.sh`. The KV cache holds the call as the model generated it, so the `old:` lines for the request after a failure show whether the model wrote a path. If it did, the parser lost it, so report it to llama.cpp.

### Token counts that include thinking blocks get `400` for their `thinking` field

Seen 2026-11-12 with Claude Code 2.1.319 and qwen3.8-flash: 2 of 44 `count_tokens` requests got `400` from the gateway (`body/thinking schema is false`). Both came within six minutes after an automatic compaction, with the request class `auxiliary`, and each counted the whole compacted conversation, whose assistant message held a `thinking` block. Claude Code's bundled code adds `thinking` to a count whenever an assistant message in it has a `thinking` or `redacted_thinking` block: `{type: "adaptive"}`, or `{type: "enabled", budget_tokens: 1024}` for models it doesn't treat as adaptive. It doesn't check `CLAUDE_CODE_DISABLE_THINKING`, so the managed settings can't stop it. The other 42 counts were single user messages, and none of the 145 `/messages` requests sent `thinking`. From its code, Claude Code then falls back to its own estimate, so the cost is a rougher context figure, with no retry and no failed turn. Before the compaction it never counted the whole conversation, presumably because it had the last response's usage; that, and what triggered the two counts, is unconfirmed.

Next step: find what llama-server does with `thinking` on `count_tokens`, which needs its key, so a run on the Mac. Then choose between accepting `{type: "adaptive"}` in `gateway/src/anthropic/schemas/MessageCountTokensParams.ts` and forwarding it, accepting it and stripping it before forwarding (a second rewrite rule, for one count), or leaving the `400`.

### A conversation wasn't restored from RAM after a second session

Seen 2026-11-06 with qwen3.8 and one slot. A second session took the slot, and when the first came back with a 14.4k-token prompt, the server reused 5,033 tokens and processed the other 9,366 (18.8 s). The prompt extended the earlier one byte for byte, and checkpoints sit at the end of each prompt, so this looks like a missed restore rather than a rollback. The same pattern restored in 78 ms in a synthetic test. Across 324 real requests, 1 of the 3 displaced prompts of 8k or more was restored. A miss at 98k would cost about 4 minutes. Low priority while one session at a time is the expected use. Next step: reproduce with `CACHE_DEBUG=1 model/serve.sh -lv 5`.

### Context checkpoints come in clusters of three per request

Seen 2026-11-03 with `-lv 5` (qwen3.6, llama.cpp build 11960): each request created about three checkpoints within a few tokens of each other, despite `--checkpoint-min-step 8192`. A slot keeps at most 32, so after about ten requests the oldest are erased, including the one after the shared system prompt and tools (~3.7k tokens) that lets a new session skip that prefix. Next step: find what triggers the extra checkpoints, and whether a larger `--ctx-checkpoints` is worth their 62.8 MiB each.

### The sandbox's config dir is shared and writable by the agent

Accepted 2026-11-06. `~/.claude-sandbox` is mounted read-write into every session, so any session can read and change every project's transcripts, prompt history and `file-history/` checkpoints. `.claude.json`, `skills`, `agents` and `commands` are writable too. `sandbox.sh` mounts `settings.json`, `rules/` and `CLAUDE.md` read-only, which stops a session leaving settings or instructions that load by themselves. What's left is a leak across projects if the allowlist has a hole, not a route to the Mac.

A disposable config dir with per-project history closed more of this and was tested on 2026-11-06, but it was dropped. It needed a seeded `.claude.json`, a list of paths to keep and a launcher guard, for limited benefit.

### The agent can write files git doesn't show

Security principles 6 and 7 require anything the agent writes to be reviewable in a git diff, and reviewed before it can alter the agent's permissions or run on the host. That includes generated and gitignored files (decided 2026-11-05), but the agent can write gitignored paths such as `node_modules`, `dist` and `.env` (`agent/README.md`, "What the sandbox doesn't cover"). In this repo, that includes a `.env` or `compose.override.yaml` beside `compose.yaml`, which `docker compose up` loads; adding `!/.env` to `.gitignore` would make it visible. It also includes `gateway/.env`, which `pnpm start` and `docker compose up` load on the Mac (chosen 2026-11-09, to fix later). Since 2026-11-13 it also includes `egress/.env`, which egress's `pnpm start` and `docker compose up` load. It holds no key, but it configures the proxy that is the agent's way to the web: its log level and limits, and under `pnpm start` its address and log file too. Compose passes every variable in it to the container, Node's own included, so `NODE_OPTIONS` there could load code into the proxy (reasoning, not a test). Verified 2026-11-12 inside a session this repo started: `gateway/.env` sits in the read-write workdir mount, so a session started here can also read the `UPSTREAM_API_KEY` it holds, not just replace it. `sandbox.sh`'s `--env-file /dev/null` covers only a `.env` at the repo root, and a session here can rewrite `compose.yaml` itself, so no way of delivering the key closes the write path while this repo is the workdir ("Keep llama-server's key out of the agent's read reach").

Installs have to write `node_modules` somewhere, so how to meet the rule is open. Untested options:

- **A Docker volume over generated folders.** The Mac and the agent stop sharing a `node_modules`, and so also Linux and macOS builds of native modules. It needs a folder list per ecosystem and misses files like `.env`.
- **A report of changed gitignored files after each session.** It covers everything, but it detects rather than prevents, has to cope with faked timestamps, and means `sandbox.sh` can't end in `exec`.
- **Working on a copy,** with changes coming back as a patch. It covers everything, but it's the biggest workflow change and loses live edits in your editor.

**Proposed:** a volume for `node_modules` first, then the report for everything else. Installs run in the container, so the volume can land now. It also keeps the container's Linux builds of native modules out of the Mac's `node_modules` (reasoning, not a test).

## Improvements

### Make bypass the default

The principles say to trust the sandbox rather than approve every tool call. The default is `acceptEdits` and bypass is opt-in (`agent/README.md`, "Run"), because approval prompts are still the human check on commands that run code. Change the default in `claude-local.sh` once priority 3 is done. That comes after the allowlist, so decide the tripwire again first ("Egress tripwire"), because bypass plus a route out removes the human check on what leaves.

### Egress tripwire

Before sessions run unattended, decide whether a refusal stops all traffic until someone looks. `egress-control.md`, decision 2, chose log only while discovery makes refusals routine, and leaned towards a latch in the proxy that refuses everything after the first refusal until a restart.

**Proposed starting point:** latch only on refusals a well-behaved tool doesn't cause:

- a name mismatch (SNI, `Host` or an absolute-form request line)
- an upgrade
- a GET or HEAD with a body
- a CONNECT inside a tunnel
- an address that isn't public
- unparsed bytes: in a tunnel, the `tunnel failed` line with a parse error already records them, and outside one they would need a `clientError` listener, since the proxy doesn't see them (`egress/README.md`, "Failures")
- a refused method other than `GET` or `HEAD`, such as a publish or push

A host not on the allowlist, and a `GET` or `HEAD` of a path the rules don't list, stay log only, since an agent looking up docs or PyPI causes them routinely. The `Egress blocked:` lines the agent reports in real sessions (`agent/claude-sandbox.example/rules/sandbox.md`) can show whether normal work ever causes a latching refusal.

**To think through:**

- What a tripped latch does to open tunnels and requests in flight. Closing each with a record needs a way to reach every open tunnel, which the proxy doesn't have: a stop leaves them unrecorded (`egress/README.md`, "Failures").
- How you learn it tripped, and how the agent tells it from a site's own error.
- How it's reset: a restart, or something lighter.
- Whether it applies under `pnpm start` and in discovery runs, or only when sessions run unattended.

### One request at a time per tunnel

Node's HTTP server serves requests sent back to back in one connection, without waiting for answers, at once: 50 in one tunnel started 50 requests to the site. So `EGRESS_MAX_CONNECTIONS` bounds open tunnels, not requests in flight or connections to sites. Each request is still checked and recorded, so nothing leaves unchecked. A client doing this on purpose could run the proxy out of memory, which ends requests in flight with no record, or get the Mac's address rate-limited by npm or GitHub. npm, git, curl, Node and Python never send requests this way, so it takes code written for it. Left as it is for now (decided 2026-11-15).

**Possible fix:** refuse a request that arrives while another in its tunnel is still in flight, as a new reason in `requestRefusalReason`, so the cap bounds requests in flight too.

### Small egress hardening

Found in review 2026-11-15. None is a way out today:

- **A target starting with `//`,** such as `//evil.example/x`, passes the plain-path check in `requestRefusalReason`. It still goes to the allowed host's address, SNI and `Host`, so only a site that read it as a URL naming its own host would misroute it. Refusing a target that starts with `//` would close that.
- **The CA has no name constraints** (`egress/src/certs/issueCertificates.ts`). Its key is deleted once the leaf is made, so this matters only if its certificate were trusted somewhere else. `nameConstraints` listing the allowed hosts would limit it; check that LibreSSL accepts them.
- **A token in a query string goes to the site,** unverified: `raw.githubusercontent.com` may accept `?token=` for a private repo's file, and its rule allows any path. That would read with a token the agent found, not write. Check how it treats `?token=` before deciding whether to refuse it.

### Explore a named Docker volume per project for the config dir

An alternative to the shared dir, as in Claude Code's dev container. Each project's config would stay off the Mac and out of other sessions' reach, and `~/.claude-sandbox` could leave Docker Desktop's file sharing. To work out: reading transcripts from the Mac, getting preferences and the `CLAUDE.md` copy in, and a prune deleting the volumes.

### Keep llama-server's key out of the agent's read reach

Since the Fastify gateway, `llama-server`'s key lives in `gateway/.env`, which is in the repo, so a session started in this repo can read it: `gateway/.env` sits in the read-write workdir mount, and the only read-only overlays are `.git`, `.vscode`, `pnpm-workspace.yaml` and `.claude` (verified 2026-11-12 from inside such a session). `agent/README.md` already accepts that everything in a mounted directory is readable, and the key's job is stopping web pages, not local processes; a session started here already gets model access through the placeholder, so what leaks is the key itself, which any process on the Mac could read anyway.

**Proposed:** point compose's `env_file` at a key file in `~/.config/ltd/` (`${HOME}` interpolates the same way it does for the `agent` service's config-dir volume, and only the gateway container receives the contents, so it adds no Docker Desktop sharing). Keep `gateway/.env` for the non-secret gateway settings.

**Costs:** it doesn't close everything. A session started in this repo can still edit `compose.yaml` to mount the new location for the next start, which is the "Files the Mac runs" rule in `agent/README.md` (review the diff before the next launch), not a placement fix. Two options that don't fully help: a read-only overlay for `gateway/.env` in `sandbox.sh`'s `project_read_only` list blocks replacing it but not reading it, and the volume/copy options under "The agent can write files git doesn't show" are the general `.env` answer across all projects and decide the write side.

**Next step:** switch the `env_file` path in `compose.yaml`, update Setup and `gateway/.env.example`, and check `docker compose config` shows no key in the repo before a launch.

### Guard the gateway's and the proxy's ways out

The gateway and the egress proxy each have a bridge of their own, `ltd-gateway-bridge` and `ltd-egress-bridge`, which gives each every route Docker Desktop has: the internet, the Mac through `host.docker.internal`, the LAN, and the other's published port. The gateway needs only `llama-server`, yet today a compromised gateway is a way to the internet that skips the egress proxy. A compromised proxy would be a way onto the Mac, since its own address check holds only while its code does. Docker Desktop's network options can't say "the internet but not the Mac" or "the Mac but not the internet": a bridge reaches everything, `enable_ip_masquerade=false` is ignored, and `internal: true` reaches nothing, not even the Mac (probed 2026-11-11). This is one form of the "second, independent enforcement layer" that `egress-control.md` leaves for later. It checks addresses and ports, not names.

**Proposed:**

- **Four networks** in place of `ltd-internal` and `ltd-bridge`, built 2026-11-14: `ltd-agent-gateway` between the agent and the gateway, `ltd-agent-egress` between the agent and the proxy, and `ltd-gateway-bridge` and `ltd-egress-bridge` for their ways out, so the two never share a network. The split alone keeps neither off the other, since any bridge reaches the Mac's loopback through `host.docker.internal`, the other's published port included. With each guard, its bridge is renamed for what the rules leave it reaching: `ltd-gateway-llama` and `ltd-egress-internet` (decided 2026-11-14). Until then those names would claim more than the networks hold.
- **A guard per service.** A small container owns the network namespace: the service's networks, published port and DNS alias move to it. It sets iptables rules with `NET_ADMIN`, then sleeps to keep the namespace alive. The service joins it with `network_mode: service:<guard>` and `depends_on: { condition: service_healthy, restart: true }`, and keeps no capabilities, so even a compromised service can't change the rules. The image is Alpine plus iptables, with a script per service. Rules refuse with `--reject-with icmp-admin-prohibited`, so a refused connection shows as "Host is unreachable", distinct from a closed port.
- **The gateway's rules:** loopback except Docker's DNS at `127.0.0.11`, replies (`ESTABLISHED,RELATED`), and new TCP to `host.docker.internal`'s IPv4 address on `llama-server`'s port. Everything else is refused, the internet and DNS included. `extra_hosts: host.docker.internal:host-gateway` on the guard puts the name in `/etc/hosts`, which the gateway shares, so it still resolves.
- **The proxy's rules:** loopback, replies, and new TCP on port 443 to anything outside the ranges in `egress/src/policy/addressRefusalReason.ts`. Everything else is refused, and all of IPv6.

**Probed 2026-11-14** on Docker Desktop 29.9.3 (kernel 7.0.14-linuxkit), with stand-in listeners rather than the real images:

- The guard needs only `NET_ADMIN`. It ran with the rest of `compose.base.yaml`'s hardening, plus a tmpfs on `/run`.
- Under the proxy's rules, `host.docker.internal`, the Mac's LAN address, the LAN router, another container and port 80 were refused, and the rule counters confirmed each match. Public HTTPS worked.
- Docker's DNS needs no exception: it forwards from outside the namespace (`ExtServers: [host(192.168.65.7)]` in `resolv.conf`). For the gateway, that makes DNS a channel out unless it's refused. Refusing it worked, with `host.docker.internal` from `/etc/hosts`. That entry includes an IPv6 address, so the guard has to ask for the IPv4 one (`getent ahostsv4`).
- The joined container, root with no capabilities, couldn't list or change the rules, links or routes.
- The agent reached each guard's alias over its internal network, the published port reached the joined service, and replies got out.
- A guard restarted by `docker compose restart` brings its service back into the new namespace, with the rules. A guard restarted or stopped outside compose leaves the service running in a dead namespace with no network, which fails closed. `docker compose up -d` doesn't notice, and `docker compose restart <service>` recovers.

**What it doesn't cover:** a compromised proxy can still reach any public host on port 443, since the rules don't know names, so the allowlist stays in the proxy. `pnpm start` on the Mac gets no guard, so the proxy keeps its own address check.

**Costs:** two more containers, and one more image to keep current (Security principle 11). Compose reads less directly, since a service's networks and ports sit on its guard. After a restart outside compose, recovery is by hand.

**Next step:** the gateway's half first, since it closes a route that exists today, whatever happens with the egress plan. Then the proxy's half. Rename each bridge with its guard. Update `compose.yaml` and its comments, the diagram in `README.md`, the checks in `agent/README.md`, and Verify in `egress-control.md`. Add Verify checks that the gateway can't reach the internet or resolve an outside name, and that the proxy can't reach `host.docker.internal`.

### Tests and CI for the boundary

The gateway's unit tests check that a refused request isn't forwarded or read, that a body over the limit gets `413`, and that the key goes to `llama-server` but never into the log. Nothing checked in covers the compose network, and there's no CI, so `pnpm check` and `pnpm test` only run by hand. The egress integration tests that pin Node's parser run on the Mac's Node, while the image takes the newest `node:24` at each start, so they don't cover the Node the proxy runs on. Next step: CI for those commands, with the egress tests on the image's Node. The network checks need Docker, so they stay in Verify for now.

### Don't echo the upstream address when a connection fails

Found in review 2026-11-12. A refused connection to `llama-server` answers `502` with `{"message":"connect ECONNREFUSED 127.0.0.1:9931"}`: `sendUpstreamRequest` rethrows the raw error, so the client gets the internal host and port. It's the only response body that isn't `llama-server`'s own, and today's only client is the local agent, so it's cleanup rather than a hole.

**Proposed:** answer a fixed body for connection errors — `reply.code(502).type('application/json').send({error:{type:'gateway_error',message:'upstream request failed'}})` — and carry the real reason in the `upstream request errored` warn line by logging `error.message` with it. Update the "answers 502 when the request fails, and logs it as errored" test to assert the fixed body and the logged reason, and say so in `gateway/README.md`'s Access control sentence about errors passing through.

### Count only the messages the rewrite changed

Found in review 2026-11-12. `anthropicRoutes.ts` logs `rewrittenMessages` as the count of `system` messages, not of changed ones: a reminder already wrapped in `<system-reminder>` tags is left byte-identical by `rewriteAnthropicSystemMessages`, yet counts as rewritten, and at `trace` the body is then logged again as `upstream request body` even though it equals `clientRequestBody`.

**Proposed:** have `rewriteAnthropicSystemMessages` return `{ messages, rewrittenIndexes }`, as the first gateway's rewrite did, and count a message only when its content changes: string content whose `trimStart()` doesn't already start with the open tag, or block content whose first block's text doesn't. Use the indexes for the `rewrittenMessages` field and to gate the trace line. Tests: `rewriteAnthropicSystemMessages.test.ts` asserts the indexes for the mixed changed/already-wrapped cases, and `anthropicRoutes.test.ts` checks that a request whose only system message is already wrapped logs `rewrittenMessages: 0` and no `upstream request body` line.

### Map Claude Code's requests to OpenAI chat completions in the gateway

llama-server's Anthropic support is a lossy conversion we don't control. Read in the source of build 12110 (commit `cd959bae9`, the one installed now) on 2026-11-09: `tools/server/README.md` gives the two Anthropic routes a few lines and makes "no strong claims of compatibility", so the code is the spec. `server_chat_convert_anthropic_to_oai` (`tools/server/server-chat.cpp`) turns each request into an OpenAI chat completions request, which then goes through the same parser as `/v1/chat/completions` (`oaicompat_chat_params_parse`, `tools/server/server-common.cpp`). With what Claude Code sends, it:

- Keeps only the `text` blocks of `system`, joined with no separator. A prompt starting `x-anthropic-billing-header:` has its `cch=` stamp overwritten, so the prompt cache survives it.
- Passes roles through unchecked, leaving them to the chat template. Qwen's templates answer a mid-conversation `system` message with `500`, which the gateway rewrites.
- Drops `is_error` from tool results, so the model never sees it, and moves a message's tool results after its text (the open issue above).
- Keeps a thinking block's text and drops its `signature`.
- Ignores `cache_control`, `metadata` (copied to a field nothing reads), `tool_choice` `none` and the tool named by `tool_choice` `tool`. Unknown block types and top-level fields are dropped silently, so llama-server never refuses a change in what Claude Code sends: only the gateway's schemas can.
- Accepts three fields the Anthropic API doesn't have: `chat_template_kwargs`, `id_slot` and `extra_params`, whose keys become llama.cpp request parameters, grammars and sampling included. The gateway's schemas refuse all three.
- Answers `500` to an image, since the server runs without a vision projector. Other errors are `400` when the code throws `std::invalid_argument` and `500` otherwise.

The OpenAI route validates no more: it shares the parser and makes the same "no strong claims" disclaimer. It is more faithful, since messages, tool calls and roles reach the template as sent and an unknown content part type gets `400`, but more permissive: every top-level field the parser doesn't use is copied into llama.cpp's request parameters, on purpose. Token counting has its own route there, `/v1/chat/completions/input_tokens`.

**Proposed:** the gateway maps Claude Code's requests to `/v1/chat/completions` itself, from the hand-written schemas in `gateway/src/anthropic/schemas/`, building every field it sends so nothing reaches llama.cpp's parameters by accident. The system message rewrite, tool result order, `is_error` and how system blocks are joined become ours to decide and test, and stop changing with llama.cpp releases. count_tokens maps to `/v1/chat/completions/input_tokens`. If it's ever refused instead, the answer must be `400` or `404`, not `501`: Claude Code 2.1.316's code can answer `501` by counting with a real Messages request, which llama-server would run in full.

**Costs:** the response side is most of the work. llama-server builds Anthropic's responses today, streaming included (`to_json_anthropic_stream`, `tools/server/server-task.cpp`): content blocks, thinking with its `signature_delta`, tool use, stop reasons and usage. The mapping must also render the history identically on every request, or the prompt cache stops matching, and it's a second translation to keep current with Claude Code.

**Next step:** write the request half only, render some logged Claude Code requests through it with llama-server's `/apply-template`, and diff them against the prompts llama-server rendered from its own conversion, in `logs/llama-server/<run>/prompts/`. That shows what a mapping would change before anyone writes the response half.

### Per-project Node versions in the sandbox

The image has only Node 24, but most projects pin an exact Node version in `package.json`'s `volta` field, and the agent has to check its work with that version.

Tested 2026-11-04 in Linux containers: neither mise nor pnpm's `node` shim reads `volta` pins. The shim silently gave Node 24 to a project pinned to 18.16.0, and with no network it failed or hung on every pinned project, even for versions baked into the image. Volta itself is unmaintained.

Two designs came out of that:

- **Baked versions.** The launcher reads the project's pin, including `volta.node`, and puts that version first on PATH. It needs no network and can fail loudly if the version isn't in the image. Four versions took the image from 1.05 GB to 1.72 GB.
- **Download each session.** It needs `nodejs.org` on the allowlist. `pnpm add` worked through a test proxy on 2026-11-06, but a Node download through it is untested. Images stay small and any version works.

### TypeScript 7

`gateway/` and `egress/` use TypeScript 6.0 because typescript-eslint supports only TypeScript below 6.1, as of 2026-11-08. Move both to 7 once typescript-eslint supports 7. oxlint, built on TypeScript 7's compiler, was the alternative to ESLint.

### `ltd` CLI

The Developer Experience principles say an engineer shouldn't need to know how this is put together. Starting it takes three terminals (`model/serve.sh`, `docker compose up`, `sandbox.sh`), and setup includes several Docker Desktop file-sharing entries by hand.

Decided 2026-11-04: a root-level `ltd` built with Commander and clack, in a `cli/` workspace member. `bin/ltd` is a small bash launcher that runs the repo's own `node`, and `ltd init` symlinks it onto your PATH. `serve.sh` and `sandbox.sh` keep their flags and still run directly: the CLI only orchestrates them. `llama-server` stays a native background process, since containers can't use Metal.

```text
ltd init                  one-time setup, including the PATH symlink
ltd up [--model qwen3.8]  start model and gateway in the background, wait until ready
ltd down                  stop both
ltd status                what's running, which model, memory used
ltd logs [gateway|model]  follow logs
ltd agent [claude flags]  run the sandbox in the current directory
ltd pull [model]          download weights
ltd config                view and change settings
```

Build `init` through `agent` first, then `pull` with one model list shared with `serve.sh`, then `config`. `ltd agent` sets `MODEL`, so it can't drift from what's being served, and `ltd config` is where the slot size gets set once for the server and the agent (see "Server sizing"). Settings go in `~/.config/ltd/`, out of the agent's reach.

**Open:** whether `ltd agent` starts the stack if it's down (proposed: yes), whether the settings are model, slots, context per slot, quant, RAM cache, prompt variant and cache debug, and whether PATH needs an option besides the symlink.

### Follow Claude Code's stable tag

`agent/package.json` pins exact 2.1.319. The aim is to follow the `stable` npm tag once it reaches 2.1.314 or later, the release that fixed settings excluded by `--setting-sources` still applying, which `claude-local.sh` relies on. Check with `npm view @anthropic-ai/claude-code dist-tags.stable`.

### Advisory checks

Nothing tells you when a dependency has a security fix: no bot or CI watches advisories. `pnpm audit` checks on demand and could run in `ltd status` or a future `ltd doctor`. It sends dependency names and versions to the registry, which is why the image build skips it.

A fix newer than the 3-day delay needs an exclude. For Claude Code, list both `@anthropic-ai/claude-code` and `@anthropic-ai/claude-code-*` under `minimumReleaseAgeExclude`, without versions, and remove them once the fix is 3 days old (tested 2026-11-04 with 2.1.318).

### Prompt tuning

Not scoped yet. It includes the TODO in `agent/claude-local.sh` to add back EnterPlanMode, ExitPlanMode and AskUserQuestion, whose descriptions are large.

### Feature flag to turn prompt logging off

`logs/llama-server/<run>/prompts/` holds, in plaintext, every file the agent read and everything the model wrote, and at `GATEWAY_LOG_LEVEL=trace` so do `logs/gateway/` and Docker's log of the gateway's container. That's the point while debugging the cache, but not every session is for debugging.

The gateway's half is done: `GATEWAY_LOG_LEVEL` defaults to `info`, which logs each request's method, URL, status and timings with no headers or bodies. `debug` adds Claude Code's headers and counts, and `trace` whole requests. Responses aren't logged.

The egress proxy's half is done too: `EGRESS_LOG_LEVEL=warn` keeps only refusals and failures, and `error` leaves no records.

**Proposed:** for the server, `LOG_PROMPTS=0 model/serve.sh` to leave out `--log-prompts-dir`. `server.log` stays, since at the default level it holds timings and slot choices rather than text. Today's behavior stays the default. The Verify section in `model/README.md` depends on the prompt logs, so it must say so.

### Log responses at `trace`

Neither the gateway nor llama-server logs what the model sent back. On 2026-11-12, with qwen3.8-flash and a 131072-token slot, Claude Code failed a compaction with `Prompt is too long · automatic compaction failed: summarization produced empty response`. The summary request got `200` and 149 output tokens, but no summary text. The likely cause is that the model called a tool despite the instruction not to, since earlier turns that called Read took 111–149 tokens, but without the response that stays a guess.

**Proposed:** at `GATEWAY_LOG_LEVEL=trace`, log each response body whole, beside the request body. Streamed replies are logged raw, as llama-server sent them, with one event per token, rather than rebuilt into the final message. That way the log is exactly what the client got, and the gateway still doesn't parse responses. `sendUpstreamRequest` sends the client a pass-through stream that keeps a copy of each chunk, and logs the text once when the response closes. It doesn't add a `data` listener to the response itself, which would start it flowing before Fastify pipes it and could drop chunks meant for the client. Other levels are unchanged. Add a `jq` command to `gateway/README.md` that joins a logged stream into the final message.

**Costs:** an estimated 100+ bytes per generated token, so a 2k-token reply would take a few hundred KB, about as much as one request body late in a session. It adds to "Gateway logs grow with the square of session length" and to what "Feature flag to turn prompt logging off" covers.

### Server sizing: slots, context length and quantization

`serve.sh` hard-codes the baseline set on 2026-11-06: Q4_K_M weights, one slot of 131072 tokens and an 8 GiB RAM cache. It was sized for 128 GB before that, with two slots of 262144 tokens and Q8_0 weights. On a 48 GB Mac, either Qwen model fits at Q4_K_M with one 128k slot or two 64k slots: qwen3.6 is 20.4 GB plus 2.5 GiB of KV, qwen3.8 is 19.0 GB plus 8 GiB. The default model moved from qwen3.8 to qwen3.6 on 2026-11-07, after a 48 GB M4 Max ran it 3–7 times faster at prefill and about 4 times faster at generation (`model/README.md`, "Speed by chip").

**Proposed:** settings for slot count, context per slot, quant and RAM cache size, with today's values as defaults, e.g. `SLOTS=2 CONTEXT=262144 QUANT=Q8_0 model/serve.sh qwen3.8`. The quant goes into `--alias` and the log directory name, so runs stay comparable.

**Coupled to the agent:** `CLAUDE_CODE_MAX_CONTEXT_TOKENS` and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` in the managed settings assume a 131072-token slot and are baked into the image. They'd move to `claude-local.sh` and follow the server's slot size from one source (see "`ltd` CLI"). Sizing lands first, so until the CLI exists the slot size is set twice, for `serve.sh` and for `sandbox.sh`. Claude Code compacts at the window minus a fixed 33k buffer. It raises the window to at least 100000, then caps it at `CLAUDE_CODE_MAX_CONTEXT_TOKENS` (2.1.316 against a stub server, 2026-11-06). The compaction request is the last main request plus ~1.6k, leaving out the newest round, so the buffer holds the summary with ~31k to spare at any slot size. A 128k slot compacts at 98k. A 64k slot compacts at 32.5k, so two of them give each session a third of the history of one 128k slot, which makes one 128k slot the better small-machine default. `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` only lowers the threshold, and `/context` doesn't show it. With one slot, a second session takes over the slot, and the RAM cache can restore the first (78 ms for 29k tokens in a synthetic test; see "A conversation wasn't restored from RAM").

### Size the RAM cache for each model and context length

`--cache-ram 8192` dates from the 131072-token slot, and the RAM cache skips a slot whose state is larger than that. Seen 2026-11-12 with qwen3.8-flash and a 262144-token slot: the first request after an automatic compaction displaced a slot of 193,259 tokens, and llama-server logged `prompt state size 9273.009 MiB exceeds cache size limit 8192.000 MiB, skipping`. Nothing was lost then, since the conversation from before a compaction isn't sent again. At that rate, though, 8 GiB holds about 170k tokens, so a longer conversation that a second session displaces can't be restored, and is processed again in full when it comes back: 3 minutes or more at that length. With the compaction window at 225000, every compaction now logs the warning.

The state is more than the KV cache: `serve.sh`'s ~30 KiB per token for qwen3.8-flash comes to ~5.5 GiB at 193k tokens, against the 9.1 GiB logged. The rest is probably the context checkpoints, so the sizes need measuring rather than working out from the KV figures.

**Proposed:** for each of qwen3.6, qwen3.8 and qwen3.8-flash, with a slot of 131072 tokens and one of 262144, measure the state of a slot as full as Claude Code leaves it, which is after a compaction request, when a request with another prefix displaces it. A small `--cache-ram` makes the warning above print the size at the default log level. Then `serve.sh` sets `--cache-ram` per model and context length, large enough for at least one full slot, and its comments record the figures. The RAM cache shares the Mac's memory with the model, so on a 48 GB Mac the larger sizes may not fit beside it; there the choice is a smaller context or a compaction window that keeps the state under the cache. If the context length becomes a launch setting ("Server sizing"), the cache size follows it there.

### Container limits

The agent's 8 CPUs and 8 GB have no recorded reason. Held there on 2026-11-05 until `./monitor.sh` shows what real work needs (`agent/README.md`, "Sizing"), since running on a 48 GB Mac means squeezing Docker, not growing it.

Measured 2026-11-05 on Docker Engine 29.9.2, whose VM has 18 CPUs and 23.4 GiB. A headless turn of Claude Code peaks at 107 to 129 MiB of process memory; long sessions are unmeasured. Full scratch space leaves 4 GB of the 8. Under `--cpus 8`, `nproc` and `os.cpus()` report 18, so tools sizing a worker pool from those start too many and get throttled.

The first gateway, before Fastify, was measured under 60 back-to-back 3 MB requests: 143 MiB, 20 processes, no throttling at 1 CPU. The Fastify gateway hasn't been measured. At 256 MB, Node's heap limit (259 MiB) would be above the container's, so running out would get it killed rather than fail cleanly.

`NODE_OPTIONS=--max-old-space-size=4096` would give Node the Mac's heap without raising the limit, but a process could then be killed at the container's limit rather than fail with a heap error.

Docker's VM holds memory it has used: about 9 GB on the Mac with no containers running. Whether a smaller VM setting caps that, and how small it can go, is the question for the 48 GB Mac.

### Script to prune old logs

Nothing removes old runs, and every run holds code and prompts in plaintext.

**Proposed:** a bash 3.2 script that deletes either all runs or those started before a given date, in `logs/llama-server/`. It goes by the `YYYYMMDD-HHMMSS` prefix of each run directory rather than file times, and prints what it would delete until it's confirmed. It refuses while `serve.sh` is running, since it writes into its newest run. The gateway's log is one file that's never rotated, so nothing removes its old lines either, and the same goes for the egress proxy's `logs/egress/egress.jsonl`.

**Run directories:** one log directory per run for the egress proxy, as the server has, moved here on 2026-11-15, to decide with this script for both the gateway and the proxy.

### Logging cleanup

The egress proxy could print each record as one console line, with request fields made safe to print, for watching a discovery run. Today it prints the same JSON to stdout as to its file, so Docker's log of the `ltd-egress` container keeps a copy of its headers and body samples, outside `logs/egress/`, where pruning doesn't reach. The gateway's container log has the same problem at `trace` ("Feature flag to turn prompt logging off").

pino-pretty solves both: it prints one line per record and can leave fields out. The Fastify gateway's first version used it as a transport target, and it was removed when that gateway was adopted (`9e65629`).

**To decide:** either trust both pino packages and use their features, or write our own logger, a step towards zero runtime dependencies (Security principle 11). The egress proxy also depends on TypeBox, for its config. Either way, a failed write to the log file must still stop the proxy (`egress/README.md`, "Failures").

### Validate `GATEWAY_LOG_FILE` path at startup

`pino/file` runs the file transport in a worker, so when `GATEWAY_LOG_FILE` names a path that can't be created (a missing or unwritable directory, or a file where a directory should be), the transport emits an unhandled `'error'` that crashes the process before `app.listen()`. `mkdir: true` doesn't help: it fails the same way, with `ENOTDIR` or `EACCES`. The gateway should check at startup that the file can be opened, and stop with an error naming the variable and the path if it can't. The egress proxy does this: `egress/src/main.ts` opens the file before building the logger.

### Move the gateway and llama-server ports

Decided 2026-11-13: each service's port spells its role on a phone keypad, clear of common defaults and of the ports the OS hands out for outgoing connections (32768 and up in the containers, 49152 and up on the Mac). Egress moved from 3128 to 3948 (EXIT) that day. The gateway moves from 9930 to 4283 (GATE), and `llama-server` from 9931 to 5262 (LAMA).

**Next step:** change every `9930` and `9931`: the defaults, `gateway/.env.example`, `compose.yaml`, `agent/managed-settings.json`, `agent/claude-local.sh`, `gateway/requests/`, `model/serve.sh`, the gateway's tests, the READMEs and `docs/`. Pick a new spare port for the second gateway `gateway/README.md` runs on 9929, check `gateway/.env` for a `GATEWAY_PORT` or `UPSTREAM_PORT`, and rebuild the agent's image, which bakes in the managed settings.
