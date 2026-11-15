# Egress control

How the agent gets a narrow way back to the web. Since egress phase 8 (2026-11-14), its container reaches the gateway and the egress proxy, and nothing else (`agent/README.md`, "The container"). Web traffic goes through the proxy, never through the gateway.

## Threat model

The threat is exfiltration after prompt injection, including through fetched pages. For each destination, ask whether an attacker can read what is sent there.

The rules that follow:

- The container holds no real credentials. The gateway holds `llama-server`'s key and refuses any request without the sandbox's own placeholder, so a token from elsewhere can't use it.
- Every way out logs, and a denied request leaves a record.
- A client that ignores the proxy settings has no other route, so it fails rather than leaks.

The shared config dir and the project directory as a way back onto the Mac are separate problems, tracked in the [backlog](backlog.md).

## Design

The proxy, `ltd-egress`, is a TypeScript server on Node's own TLS and HTTP code, in its own container, on a network it shares with the agent alone. It terminates TLS, so it can check the names, method and path of every request ("Why it terminates TLS"), and it sends each allowed request to its site as a new request. [`egress-requirements.md`](egress-requirements.md) holds the requirements and what each build phase added, and [`egress/README.md`](../egress/README.md) describes the code and its logs.

The first version, last in git at `678482a` and removed in `2e5d341`, took the same approach. Its design notes are in this file at that commit.

### First allowlist

| Host                        | Allowed                                                                                            | For                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `registry.npmjs.org`        | GET, HEAD                                                                                          | Installs, not `npm publish`                                                                  |
| `github.com`                | `GET /<owner>/<repo>/info/refs?service=git-upload-pack` and `POST /<owner>/<repo>/git-upload-pack` | `git clone` and `git fetch`, not `git push`                                                  |
| `raw.githubusercontent.com` | GET, HEAD                                                                                          | Single files from public repos                                                               |
| `api.github.com`            | GET, HEAD                                                                                          | Issues, pull requests and comments, at GitHub's unauthenticated limit of 60 requests an hour |

A discovery run with denials logged shows what to add, and each entry is added by hand after review. PyPI (`pypi.org`, `files.pythonhosted.org`) waits until a project or the image brings a package tool, since `ltd-agent` has no `pip`, `uv` or `pipx`. `codeload.github.com` tarballs stay out until something needs them.

The first version's image passed a run from `ltd-agent` against the real hosts on 2026-11-07: `npm install`, a full `git clone`, a raw file and an API read worked, while `git push`, a `PUT` to npm, an SNI swap and an unlisted host got `403`.

### Why it terminates TLS

A CONNECT tunnel shows the proxy one name, and nothing ties the rest of the tunnel to it. CDNs pick the site from the names inside, so a tunnel to an allowed host can reach other sites on the same CDN, an attacker's among them. On 2026-11-06, `curl --connect-to` opened the same connection a tunnel would:

| Client sent                                                          | Result                                      |
| -------------------------------------------------------------------- | ------------------------------------------- |
| SNI and `Host` `discord.com`, to npm's Cloudflare address            | Discord's page, with a valid certificate    |
| SNI `registry.npmjs.org`, `Host: discord.com`                        | `403` from Cloudflare                       |
| SNI `files.pythonhosted.org`, `Host: www.reddit.com`, on Fastly      | `200` from Reddit                           |
| SNI `files.pythonhosted.org`, `Host: www.theguardian.com`, on Fastly | `421`, so Fastly's check varies by customer |

Reading SNI without terminating TLS needs no CA and stops the first case, but not the third, where the log would name PyPI while the data went to Reddit. It also can't see a method or path, and `npm publish` goes to the same host as installs, so prompt injection could publish project data to a public package with an attacker's token. That fails the threat model's test, and so would `git push` to a public repo. ECH could also hide the real SNI, which is reasoning, not a test.

Terminating costs a CA setting per runtime. A tool that doesn't trust the CA fails, which is loud and safe.

## Verify

Run checks 1 to 5 inside a session, approving each command, and checks 6 and 7 on the Mac.

1. No route to the Mac or the internet except through the proxy. `--noproxy '*'` skips the proxy. Expect `exit 6` twice, since neither name resolves, then `exit 7`, no route to an address.

   ```sh
   curl -s --max-time 3 --noproxy '*' host.docker.internal:9931/health; echo "exit $?"
   curl -s --max-time 3 --noproxy '*' https://example.com; echo "exit $?"
   curl -s --max-time 3 --noproxy '*' https://1.1.1.1; echo "exit $?"
   ```

2. Only container names resolve. Expect the first to fail and the other two to print an address:

   ```sh
   getent hosts example.com; echo "exit $?"
   getent hosts ltd-gateway
   getent hosts ltd-egress
   ```

3. The gateway exposes only the Messages paths. Expect `404` for all three: two paths it doesn't serve, and a name it isn't reached by.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/slots
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/health
   curl -s -o /dev/null -w '%{http_code}\n' ltd-gateway:9930/anthropic/v1/messages -X POST -H 'Host: evil.example'
   ```

4. The key isn't in the container. Expect only the placeholder:

   ```sh
   tr '\0' '\n' < /proc/1/environ | grep ANTHROPIC_AUTH_TOKEN
   ```

5. The egress allowlist holds. Expect `200` for an allowed host, with `tunnel closed` and `request completed` lines in `logs/egress/egress.jsonl`. Then the proxy's `403` to the CONNECT for any other host, with a `tunnel refused` line, and `exit 6` for plain HTTP, which skips the proxy and can't resolve the name. A refused CONNECT leaves `http_code` at `000`, so the second command reads `http_connect`.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' https://registry.npmjs.org/
   curl -s -o /dev/null -w '%{http_connect}\n' https://example.com/
   curl -s http://registry.npmjs.org/; echo "exit $?"
   ```

6. On the Mac, the gateway and the proxy share no network. Expect `exit 2` twice, since neither resolves the other's name:

   ```sh
   docker exec ltd-gateway getent hosts ltd-egress; echo "exit $?"
   docker exec ltd-egress getent hosts ltd-gateway; echo "exit $?"
   ```

7. On the Mac, the checks in `gateway/README.md` pass.

## Decisions

Settled 2026-11-07.

1. **The proxy's implementation: TypeScript, on Node's own TLS and HTTP code.** It's the same stack as the gateway, and runs on the Mac without Docker. Its two runtime dependencies, pino for the log and TypeBox for its settings, are the gateway's too (corrected 2026-11-15; the first version had none). mitmproxy was chosen first, built and tested, then dropped the same day: it added 41 packages and the repo's first Python, and much of its addon worked around defaults that fail open. Its test cases carried over. What we give up is HTTP/2 and WebSockets ready-made, if the web tools ever need them.
2. **Tripwire: log only.** Denials will be routine during discovery, so stopping on the first one would cut off real work. Decide again before "Make bypass the default" lands, since nobody is approving commands then. A latch in the proxy, denying everything after the first denial until it restarts, looks best. Stopping the container from the proxy would need the Docker socket, which must never be in that container.
3. **What the allowlist can stop on a host it allows: methods and paths.** Terminating TLS lets it refuse `npm publish` and `git push` on hosts that also serve reads. A read-only mirror was the other option, but it would need one per ecosystem, and approving each command isn't a firm boundary (Security principle 2).

Later: a second, independent enforcement layer, and the web search and fetch tools, which reopen response-body logging and HTTP/2. A name-constrained CA was dropped: it would be reissued with each allowlist change, for little gain, since only the sandbox trusts the CA.

## Known limits

- A container escape reaches Docker Desktop's VM and its file-sharing roots, including the key in `~/.config/ltd`. Accepted 2026-11-04: the key exists to keep malicious websites off `llama-server`, not to keep out what already runs on the Mac.
- The placeholder is fixed and in the repo, so any process on the Mac or local container can use the two Messages paths through the published port. They have to send an allowed `Host`, which anything but a browser can. Accepted 2026-11-04, for the same reason.
- The internal networks' DNS answers container names only. Tools that resolve a name before using the egress proxy fail; curl, npm, pip and git over HTTPS send the hostname in CONNECT and work.
- Each runtime needs its own setting to trust the proxy's CA, and a tool that ships its own list of trusted CAs ignores the usual ones: git needed `GIT_SSL_CAINFO`. Such a tool fails rather than leaks. uv, Bun, Cargo, Go and Java are untested, and none is in the image or has its registry on the allowlist yet.
- Clone and download counts are visible to a repo's or package's owner, so repeated fetches could leak a little data very slowly. This is reasoning, not a test.
- Any public repo or package the agent reads is untrusted input, as Security principle 1 assumes.
