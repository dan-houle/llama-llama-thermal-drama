# Sample sandbox config

Starting files for `~/.codex-sandbox`, Codex's files for the sandbox. Both load in every session and are read-only in the container, so edit them on the Mac. `sandbox.sh` adds the folders Codex writes: `auth/` for your ChatGPT login, and `sessions/` and `archived_sessions/` for transcripts.

- **`config.toml`:** your preferences, such as the model. The image's `requirements.toml` decides what it can't change, and the entrypoint adds the project's trust setting to a copy at each start, so leave `[projects]` out.
- **`AGENTS.md`:** tells the agent what the sandbox allows: the read-only files and the network. Codex also loads the project's own `AGENTS.md` files. Update it when the mounts or the network change, then copy it again.

From the repo root:

```sh
mkdir -p ~/.codex-sandbox
cp -n codex/codex-sandbox.example/config.toml ~/.codex-sandbox/
cp codex/codex-sandbox.example/AGENTS.md ~/.codex-sandbox/
```

`cp -n` keeps an existing `config.toml`, such as the empty one `sandbox.sh` creates at the first launch, so merge the keys you want into it by hand. Copy rather than symlink: the container doesn't mount this repo, so a link into it would point nowhere there.
