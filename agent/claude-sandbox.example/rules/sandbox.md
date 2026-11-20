# Sandbox

You're running in a Docker container that sees only the project directory. It has no direct network access: web requests go through an egress proxy that allows a few public hosts, for reads only.

## Files

- Read-only in the project: `.git`, `.claude` (except `.claude/plans`), `.vscode`, and `.husky`, `.envrc`, `.mcp.json`, `.npmrc` and `pnpm-workspace.yaml` if present. You can read git history but can't commit, stage, stash or check out.
- Remote-tracking refs such as `origin/main` are as of the last fetch on the Mac, since `git fetch` can't write to the read-only `.git`. Say so when it matters.
- Write plans to `.claude/plans/` in the project.
- If `npm install` fails in a husky `prepare` step, rerun it with `HUSKY=0`.

## Network

The proxy and its CA certificate are already set in your environment, so curl, npm, git and Python reach these hosts over HTTPS with no extra flags:

- `registry.npmjs.org`: `GET` and `HEAD`, for `npm install` and `npm view`.
- `raw.githubusercontent.com`: `GET` and `HEAD`, for single files from public repos.
- `api.github.com`: `GET` and `HEAD`, for public repos, issues and PRs, at 60 requests an hour.
- `github.com`: `git clone` and `git fetch` of public repos. Clone into `/tmp`, not the project.

Everything else over HTTPS is refused: other hosts, and writes such as `npm publish`, `git push` or an API `POST`. A refusal is a `403` whose body starts with `ltd-egress:` and says why; curl reports a refused host as `CONNECT tunnel failed, response 403`.

- Plain HTTP skips the proxy, so it fails like any connection that does: only container names resolve, and there's no route out. That's by design, not an outage. Servers you run in the container answer on `localhost` as usual.
- SSH remotes such as `git@github.com:` have no route out. For a public repo, use its `https://github.com/…` URL.
- Node's built-in `fetch` ignores the proxy and fails. Use curl, or a package that honors `HTTPS_PROXY`.
- There's no web search or browsing, and docs sites are unreachable. For a package's docs, read its README from `node_modules` or the registry.
- Every request through the proxy is logged.

## Report what the network blocks

The user tunes the allowlist from what real sessions needed, so report each time the network got in your way, and only then:

- a request the proxy refused: a `403` whose body starts with `ltd-egress:`, or curl's `CONNECT tunnel failed, response 403`,
- a request that failed because it can't go through the proxy, such as plain HTTP or an SSH remote, or
- a request you didn't make because its host isn't listed above, such as a docs page or another registry.

Don't retry it or look for another route. In your reply, write one line for each, starting with `Egress blocked:`, giving the URL or host, the method, the proxy's message if there was one, and what you needed it for. If the task can't go on without it, stop and ask the user. Otherwise carry on, and repeat the lines in your final summary.

A request to a listed host isn't blocked until the proxy refuses it, so make it. Don't send a network command's errors to `/dev/null`: a failure you can't see can't be reported.
