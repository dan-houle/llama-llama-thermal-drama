# Egress control

How the agent gets a narrow way back to the web. Its container reaches the gateway and the egress proxy, and nothing else (`agent/README.md`, "The container"). Web traffic goes through the proxy, never through the gateway.

## Threat model

The threat is exfiltration after prompt injection, including through fetched pages. For each destination, ask whether an attacker can read what is sent there.

The rules that follow:

- The container holds no real credentials. The gateway holds `llama-server`'s key and refuses any request without the sandbox's own placeholder, so a token from elsewhere can't use it.
- Every way out logs, and a denied request leaves a record.
- A client that ignores the proxy settings has no other route, so it fails rather than leaks.

The shared config dir and the project directory as a way back onto the Mac are separate problems, tracked in the [backlog](backlog.md).

## Design

The proxy, `ltd-egress`, is a TypeScript server on Node's own TLS and HTTP code, in its own container, on a network it shares with the agent alone. It terminates TLS, so it can check the names, method and path of every request, and it sends each allowed request to its site as a new request. [`egress/README.md`](../egress/README.md) describes what it allows, its logs and its code.

The gateway and the proxy each run in the network namespace of a guard container, whose iptables rules ([`guard/`](../guard/)) limit where they can connect: the gateway to `llama-server`'s port alone, and the proxy to port 443 on public IPv4 addresses and to DNS through Docker's resolver. So a compromised gateway can't skip the proxy, and a compromised proxy can't reach the Mac or the LAN. Neither has the capability to change the rules, and neither namespace routes traffic for other containers. The rules check addresses, not names, so a compromised proxy could still reach any public host on port 443, and send DNS queries. Docker Desktop's network options can't do this: a bridge reaches the internet, the Mac and the LAN, and an internal network reaches nothing, not even the Mac.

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

Run checks 1 to 5 in a session, approving each command, and 6 to 8 on the Mac.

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

5. The egress allowlist holds. Expect `200` for an allowed host, with `tunnel closed` and `request completed` lines in `logs/egress/egress.jsonl`. Then the proxy's `403` to the CONNECT for any other host, with a `tunnel refused` line; a refused CONNECT leaves `http_code` at `000`, so this command reads `http_connect`. Then `exit 6` for plain HTTP, which skips the proxy and can't resolve the name.

   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' https://registry.npmjs.org/
   curl -s -o /dev/null -w '%{http_connect}\n' https://example.com/
   curl -s http://registry.npmjs.org/; echo "exit $?"
   ```

6. On the Mac, the gateway reaches `llama-server` and nothing else. With `model/serve.sh` running, expect `exit 0` for its port. Then an error and `exit 1` for the proxy's port on the Mac and for a public address, and `exit 2` for an outside name, since the gateway's DNS is refused. The last two commands list the guard's rules, where the final `REJECT` counts the refusals, then `-P FORWARD DROP` twice, so nothing routes through the namespace past the rules.

   ```sh
   reach() { docker exec "$1" timeout 3 bash -c "< /dev/tcp/$2/$3"; echo "exit $?"; }
   reach ltd-gateway host.docker.internal 5262
   reach ltd-gateway host.docker.internal 3948
   reach ltd-gateway 1.1.1.1 443
   docker exec ltd-gateway getent hosts example.com; echo "exit $?"
   docker exec ltd-gateway-guard iptables -L OUTPUT -n -v
   docker exec ltd-gateway-guard sh -c 'iptables -S FORWARD; ip6tables -S FORWARD'
   ```

7. On the Mac, the proxy reaches port 443 on public addresses and nothing else. With `reach` from check 6, expect an error and `exit 1` for port 443 on the Mac and on a private address, and for port 80, then `exit 0` for public HTTPS. Then `exit 2`, since the proxy shares no network with the gateway, so it can't resolve the gateway's name. The last two commands list the guard's rules, where each `REJECT` counts its refusals, then `-P FORWARD DROP` twice, as for the gateway.

   ```sh
   reach ltd-egress host.docker.internal 443
   reach ltd-egress 10.0.0.1 443
   reach ltd-egress 1.1.1.1 80
   reach ltd-egress 1.1.1.1 443
   docker exec ltd-egress getent hosts ltd-gateway; echo "exit $?"
   docker exec ltd-egress-guard iptables -L OUTPUT -n -v
   docker exec ltd-egress-guard sh -c 'iptables -S FORWARD; ip6tables -S FORWARD'
   ```

8. On the Mac, the checks in `gateway/README.md` pass.

## Decisions

1. **TypeScript, on Node's own TLS and HTTP code.** It's the same stack as the gateway, with the same two runtime dependencies, pino and TypeBox, and it runs on the Mac without Docker. mitmproxy was built and dropped: it added 41 packages and the repo's first Python, and much of its addon worked around defaults that fail open. What it gives up is mitmproxy's HTTP/2 and WebSockets, if the web tools ever need them.
2. **Tripwire: log only, for now.** Refusals are routine while the allowlist grows, so stopping on the first one would cut off real work. Decide again before "Make bypass the default" lands, since nobody approves commands then (backlog, "Egress tripwire"). A latch in the proxy, refusing everything after the first refusal until it restarts, looks best. Stopping the container from the proxy would need the Docker socket, which must never be in that container.
3. **Rules for methods and paths on allowed hosts.** They refuse `npm publish` and `git push` on hosts that also serve reads. A read-only mirror would need one per ecosystem, and approving each command isn't a firm boundary (Security principle 2).

Later: a second layer that checks names, since the guards check only addresses, and the web search and fetch tools, which reopen response-body logging and HTTP/2.

## Known limits

- A container escape reaches Docker Desktop's VM and its file-sharing roots, including the key in `~/.config/ltd`. Accepted, since the key exists to keep malicious websites off `llama-server`, not to keep out what already runs on the Mac.
- The placeholder is fixed and in the repo, so any process on the Mac or local container can use the two Messages paths through the published port. They have to send an allowed `Host`, which anything but a browser can. Accepted for the same reason.
- The internal networks' DNS answers container names only. Tools that resolve a name before using the egress proxy fail; curl, npm, pip and git over HTTPS send the hostname in CONNECT and work.
- Each runtime needs its own setting to trust the proxy's CA, and a tool that ships its own list of trusted CAs ignores the usual ones: git needed `GIT_SSL_CAINFO`. Such a tool fails rather than leaks. uv, Bun, Cargo, Go and Java are untested, and none is in the image or has its registry on the allowlist yet.
- Clone and download counts are visible to a repo's or package's owner, so repeated fetches could leak a little data very slowly. This is reasoning, not a test.
- Any public repo or package the agent reads is untrusted input, as Security principle 1 assumes.
- A guard restarted outside compose, such as from Docker Desktop, or recreated by a `docker compose up` that names only the guard, leaves its service running with no network, which fails closed. `docker compose up -d --force-recreate <service>` recovers.
