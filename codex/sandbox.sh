#!/usr/bin/env bash
# Run Codex in a Docker container against OpenAI, with only the current
# directory and parts of its config folder visible. This script does what
# depends on where you start it; compose.openai.yaml holds the container's
# settings, and the image holds the rest.
# Usage: cd <project> && <this repo>/codex/sandbox.sh [extra codex flags]
# See codex/README.md.
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"

# The directory the agent works in, mounted read-write: whatever you start in.
# Docker Desktop's file-sharing list is the only check on it (README, Setup).
workdir="$(pwd -P)"

# Parts of the project that the Mac runs or trusts, mounted read-only over the
# rest. .claude, .vscode, .codex and .agents are created empty if missing, so
# the agent can't create them either. The rest are protected only if they
# exist, since an empty .git or .mcp.json would change how tools on the Mac
# behave.
mkdir -p "$workdir/.claude" "$workdir/.vscode" "$workdir/.codex" "$workdir/.agents"
project_read_only=(.claude .vscode .codex .agents)
for name in .git .husky .envrc .mcp.json .npmrc pnpm-workspace.yaml; do
  if [[ -e "$workdir/$name" ]]; then
    project_read_only+=("$name")
  fi
done

# Codex's files on the Mac, shared by every session. The container's config
# folder is scratch space, cleared at exit, so a session can leave nothing for
# later ones except transcripts and the ChatGPT login in auth/, which only you
# should be able to read.
config_dir="$HOME/.codex-sandbox"
mkdir -p "$config_dir/sessions" "$config_dir/archived_sessions"
mkdir -p "$config_dir/auth"
chmod 700 "$config_dir/auth"

# Read-only in the container, so each must exist first, or Docker creates a
# directory in its place.
for name in config.toml AGENTS.md; do
  if [[ ! -f "$config_dir/$name" ]]; then
    : > "$config_dir/$name"
  fi
done

# This runs inside a project the agent can write to, and compose reads config
# from what's around it. With --file it ignores any compose file or .env in
# the current directory; --env-file stops it reading a .env beside the compose
# file, which an agent working in this repo could write. Quiet, since starting
# the guard rebuilds its image, and the build's output would come before the
# TUI; errors still print.
compose=(docker compose --progress quiet --file "$repo_root/compose.openai.yaml" --env-file /dev/null)

# Checks Docker Hub for a newer base image; quick if nothing changed.
"${compose[@]}" build --quiet codex

codex_home=/home/agent/.codex

# What the agent can see, and where it starts.
run_args=(
  run --rm
  --volume "$workdir:$workdir"
  --workdir "$workdir"
  --volume "$config_dir/config.toml:/etc/ltd-codex/config.toml:ro"
  --volume "$config_dir/AGENTS.md:/etc/ltd-codex/AGENTS.md:ro"
  --volume "$config_dir/auth:$codex_home/auth"
  --volume "$config_dir/sessions:$codex_home/sessions"
  --volume "$config_dir/archived_sessions:$codex_home/archived_sessions"
)
for name in "${project_read_only[@]}"; do
  run_args+=(--volume "$workdir/$name:$workdir/$name:ro")
done

echo "sandbox: mounting $workdir" >&2
exec "${compose[@]}" "${run_args[@]}" codex "$@"
