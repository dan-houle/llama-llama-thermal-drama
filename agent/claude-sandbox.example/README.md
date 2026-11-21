# Sample sandbox config

Starting files for `~/.claude-sandbox`, Claude Code's config dir in the sandbox. Both load in every session and are read-only in the container, so edit them on the Mac.

- **`settings.json`:** your preferences. `tui` and `theme` set the look; fullscreen types slowly in Terminal.app ([`../README.md`](../README.md), "Terminals"). `skipDangerousModePermissionPrompt` skips the bypass mode warning, since accepting it can't be saved to this read-only file. `env` is for your own variables: leave out those the managed settings or `claude-local.sh` set, since the managed settings win anyway and this file would override `claude-local.sh`.
- **`rules/sandbox.md`:** tells the agent what the sandbox allows: the read-only files, and the hosts it can reach through the egress proxy. Without it, sessions assumed they had no network. Update it when the allowlist, the mounts or the permission rules change, then copy it again.

From the repo root:

```sh
mkdir -p ~/.claude-sandbox/rules
cp -n agent/claude-sandbox.example/settings.json ~/.claude-sandbox/
cp agent/claude-sandbox.example/rules/sandbox.md ~/.claude-sandbox/rules/
```

`cp -n` keeps an existing `settings.json`, such as the empty one `sandbox.sh` creates at the first launch, so merge the keys you want into it by hand. Copy rather than symlink: the container doesn't mount this repo, so a link into it would point nowhere there.

## Blocked requests

The rules ask the agent to report each request the network blocked, or that it skipped because the host isn't allowed, on a line starting `Egress blocked:`. The proxy's log shows the refusals; these lines add what each was for, and the requests that never reached the proxy. To collect them from every session's transcript:

```sh
grep -rhoE 'Egress blocked:[^"\\]*' ~/.claude-sandbox/projects/ | sort | uniq -c | sort -rn
```
