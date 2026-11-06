#!/usr/bin/env bash
# Run Claude Code in a Docker container against the local llama-server
# (model/serve.sh), through the gateway on the closed network (gateway/). Only
# the current directory is visible, plus Claude Code's config dir. This script
# does what depends on where you start it; compose.yaml holds the container's
# settings, and the image (agent/Dockerfile) holds Claude Code, its settings,
# and how it starts (agent/claude-local.sh).
# Usage: cd <project> && <this repo>/agent/sandbox.sh [extra claude flags]
#   MODEL   name sent to the server (default qwen3.6). The server serves one
#           model and ignores it, but it shows up in Claude Code and the logs.
#   PROMPT  system prompt variant: simple (default), default or bare.
# See agent/README.md for setup and verification steps.
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"

# The directory the agent works in, mounted read-write: whatever you start in.
# Docker Desktop's file-sharing list is the only check on it (README, Setup).
workdir="$(pwd -P)"

# Parts of the project that the Mac runs or trusts, mounted read-only over
# the rest so an agent can't change what runs outside the container: git
# hooks and config (the agent can still read history, but not commit or
# stage), Claude Code and VS Code project settings, husky hooks, and direnv,
# MCP, npm and pnpm config. .claude and .vscode are created empty if missing,
# so the agent can't create them either; .claude/plans stays writable for plan
# files. The rest are protected only if they exist, since an empty .git or
# .mcp.json would change how tools on the Mac behave.
mkdir -p "$workdir/.claude/plans" "$workdir/.vscode"
project_read_only=(.claude .vscode)
for name in .git .husky .envrc .mcp.json .npmrc pnpm-workspace.yaml; do
  if [[ -e "$workdir/$name" ]]; then
    project_read_only+=("$name")
  fi
done

# Claude Code's config dir, shared by every sandboxed session and mounted
# read-write: transcripts, prompt history and onboarding flags, plus any
# settings, rules or skills you keep there. The agent can change all of it,
# so never use it as the config dir of a Claude Code outside the container.
# What must hold is in the image's managed settings, which outrank it.
config_dir="$HOME/.claude-sandbox"
mkdir -p "$config_dir"

# A fresh copy of your global CLAUDE.md at each launch, so a session's edits
# don't carry over and ~/.claude itself is never shared with Docker. Removed
# first, whatever a session left in its place: a symlink isn't followed, and
# a directory doesn't abort the launch. Keep sandbox-only instructions in
# $config_dir/rules/, which this leaves alone.
rm -rf "$config_dir/CLAUDE.md"
if [[ -f "$HOME/.claude/CLAUDE.md" ]]; then
  cp "$HOME/.claude/CLAUDE.md" "$config_dir/CLAUDE.md"
fi

# This runs inside a project the agent can write to, and compose reads config
# from what's around it. With --file it ignores any compose file or .env in
# the current directory; --env-file stops it reading a .env beside compose.yaml,
# which an agent working in this repo could write.
compose=(docker compose --file "$repo_root/compose.yaml" --env-file /dev/null)

# Build the image, checking Docker Hub for a newer node:24-trixie-slim (Node
# and Debian security fixes); a quick cache hit when nothing changed.
"${compose[@]}" build --quiet agent

# What the agent can see of the project, and where it starts.
run_args=(
  run --rm
  --volume "$workdir:$workdir"
  --workdir "$workdir"
  --volume "$workdir/.claude/plans:$workdir/.claude/plans"
)
for name in "${project_read_only[@]}"; do
  run_args+=(--volume "$workdir/$name:$workdir/$name:ro")
done

echo "sandbox: mounting $workdir" >&2
exec "${compose[@]}" "${run_args[@]}" agent "$@"
