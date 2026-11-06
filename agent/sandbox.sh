#!/usr/bin/env bash
# Run Claude Code in a Docker container, with only the current directory and
# its config dir visible. This script does what depends on where you start it;
# compose.yaml holds the container's settings, and the image holds the rest.
# Usage: cd <project> && <this repo>/agent/sandbox.sh [extra claude flags]
#   MODEL   name shown in Claude Code and the logs (default qwen3.6).
#   PROMPT  system prompt variant: simple (default) or default.
# See agent/README.md.
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"

# The directory the agent works in, mounted read-write: whatever you start in.
# Docker Desktop's file-sharing list is the only check on it (README, Setup).
workdir="$(pwd -P)"

# Parts of the project that the Mac runs or trusts, mounted read-only over the
# rest. .claude and .vscode are created empty if missing, so the agent can't
# create them either; .claude/plans stays writable for plan files
# (plansDirectory in the managed settings). The rest are protected only if they
# exist, since an empty .git or .mcp.json would change how tools on the Mac
# behave.
mkdir -p "$workdir/.claude/plans" "$workdir/.vscode"
project_read_only=(.claude .vscode)
for name in .git .husky .envrc .mcp.json .npmrc pnpm-workspace.yaml; do
  if [[ -e "$workdir/$name" ]]; then
    project_read_only+=("$name")
  fi
done

# Claude Code's config dir, shared by every session and writable by the agent,
# so never use it as the config dir of a Claude Code outside the container.
# What must hold is in the image's managed settings, which outrank it.
config_dir="$HOME/.claude-sandbox"
mkdir -p "$config_dir"

# These load by themselves in every later session, so they're read-only: a
# session can't leave settings or instructions for later ones. Each must exist
# first, or Docker creates a directory in its place.
mkdir -p "$config_dir/rules"
if [[ ! -f "$config_dir/settings.json" ]]; then
  echo '{}' > "$config_dir/settings.json"
fi

# A fresh copy of your global CLAUDE.md at each launch, so ~/.claude itself is
# never shared with Docker. Keep sandbox-only instructions in $config_dir/rules/.
if [[ -f "$HOME/.claude/CLAUDE.md" ]]; then
  cp "$HOME/.claude/CLAUDE.md" "$config_dir/CLAUDE.md"
else
  : > "$config_dir/CLAUDE.md"
fi

# This runs inside a project the agent can write to, and compose reads config
# from what's around it. With --file it ignores any compose file or .env in
# the current directory; --env-file stops it reading a .env beside compose.yaml,
# which an agent working in this repo could write.
compose=(docker compose --file "$repo_root/compose.yaml" --env-file /dev/null)

# Checks Docker Hub for a newer base image; quick if nothing changed.
"${compose[@]}" build --quiet agent

# What the agent can see, and where it starts.
run_args=(
  run --rm
  --volume "$workdir:$workdir"
  --workdir "$workdir"
  --volume "$workdir/.claude/plans:$workdir/.claude/plans"
  --volume "$config_dir/CLAUDE.md:$config_dir/CLAUDE.md:ro"
  --volume "$config_dir/settings.json:$config_dir/settings.json:ro"
  --volume "$config_dir/rules:$config_dir/rules:ro"
)
for name in "${project_read_only[@]}"; do
  run_args+=(--volume "$workdir/$name:$workdir/$name:ro")
done

echo "sandbox: mounting $workdir" >&2
exec "${compose[@]}" "${run_args[@]}" agent "$@"
