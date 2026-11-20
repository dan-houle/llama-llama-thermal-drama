# Agent: SSH remotes over HTTPS

A proposal, drafted 2026-11-20 and not yet agreed. Nothing here is built.

## The problem

- A project's `origin` is often an SSH remote, such as `git@github.com:owner/repo.git`. In the sandbox, SSH has no route out: the network allows only the egress proxy, and the proxy speaks HTTPS.
- In one session, the agent ran `git fetch origin 2>/dev/null` in a project with an SSH `origin`. The fetch failed, the proxy logged nothing since nothing reached it, and the redirected errors hid the failure, so the agent went on to read `origin/main` without knowing it was stale.
- The sandbox rules now say that SSH remotes have no route out, that `origin/main` is as of the Mac's last fetch, and not to hide a network command's errors. That keeps the agent from being misled, but an SSH URL still fails even for a public repo the proxy would allow.

## Why the proxy can't carry SSH

- The proxy opens tunnels only to port 443, and decrypts each one to check every HTTP request in it ([`egress/README.md`](../egress/README.md), "Checks"). SSH isn't HTTP over TLS, so it fails at the handshake, GitHub's SSH on `ssh.github.com:443` included.
- Passing SSH through unchecked would give up what the proxy is for: it couldn't tell a fetch from a push, or see what was sent. That's why the README rejects reading SNI without terminating TLS ("Why it terminates TLS").
- GitHub asks for a key over SSH even for a public repo, and the sandbox holds no credentials.

## Proposal

Have git rewrite GitHub's SSH URLs to HTTPS, which goes through the proxy. In `agent/Dockerfile`, after the packages are installed:

```dockerfile
# GitHub's SSH URLs as HTTPS, which goes through the egress proxy.
RUN git config --system url."https://github.com/".insteadOf "git@github.com:" \
  && git config --system --add url."https://github.com/".insteadOf "ssh://git@github.com/"
```

In `agent/managed-settings.json`, beside `GIT_SSL_CAINFO`:

```json
"GIT_TERMINAL_PROMPT": "0",
```

- `insteadOf` rewrites a URL each time git uses it, so it works with the read-only `.git/config`, and the project's remotes stay as they are on the Mac.
- `git clone` and `git ls-remote` of a public repo then work through the proxy, and `git push` is still refused. Each attempt leaves lines in the proxy's log.
- A private repo still fails, since there are no credentials, but visibly: GitHub answers `401`, which the proxy logs, and with `GIT_TERMINAL_PROMPT=0` git stops at once with "terminal prompts disabled".
- `git fetch` into the project still fails, since `.git` is read-only.
- The rules' SSH line then becomes "git rewrites SSH remotes for `github.com` to HTTPS; other SSH remotes have no route out."

## Open questions

1. Rewrite `git@gitlab.com:` and `git@codeberg.org:` too, once those hosts are allowed ([`egress-allowlist-hosts.md`](egress-allowlist-hosts.md))?
2. Put the rewrite in `managed-settings.json` instead, as `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_0` and `GIT_CONFIG_VALUE_0`, beside git's other settings? It would then apply only to Claude Code's commands, not to a shell opened with `docker exec`.
3. Add the checks below to the Verify section of [`agent/README.md`](../agent/README.md)?

## Verification

`agent/` has no automated checks, so in a session once the image is rebuilt:

1. `git ls-remote git@github.com:nodejs/node.git HEAD` prints a commit, and the proxy logs requests to `github.com` for `/nodejs/node.git`.
2. `git ls-remote git@github.com:nodejs/no-such-repo.git` fails at once with "terminal prompts disabled", and the proxy logs a `401`. GitHub answers a missing repo the same way as a private one.
3. In a clone in `/tmp`, `git push origin HEAD:refs/heads/probe` fails with the proxy's `403`, as before.
