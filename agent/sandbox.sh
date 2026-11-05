#!/usr/bin/env bash
# Run Claude Code in a Docker container against the local llama-server
# (model/serve.sh), through the gateway's published port (gateway/). Only the
# current directory is visible, plus Claude Code's config dir. This script
# sets up the sandbox; the image (agent/Dockerfile) holds Claude Code, its
# settings, and how it starts (agent/claude-local.sh).
# Usage: cd <project> && <this repo>/agent/sandbox.sh [extra claude flags]
#   MODEL   name sent to the server (default qwen3.6). The server serves one
#           model and ignores it, but it shows up in Claude Code and the logs.
#   PROMPT  system prompt variant: simple (default), default or bare.
# See agent/README.md for setup and verification steps.
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
key_file="$HOME/.config/ltd/llama-api-key"
if [[ ! -f "$key_file" ]]; then
  echo "missing API key file $key_file (see model/README.md)" >&2
  exit 1
fi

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

# Build the image, checking Docker Hub for a newer node:24-trixie-slim (Node
# and Debian security fixes); a quick cache hit when nothing changed. --pull
# makes the check happen even if a copy of the base is in the local image
# store, which Docker would otherwise use as is.
image=ltd-agent
docker build --quiet --pull --tag "$image" \
  --file "$repo_root/agent/Dockerfile" "$repo_root" > /dev/null

# The key is passed by name (--env NAME), so its value never appears on a
# command line.
ANTHROPIC_AUTH_TOKEN="$(cat "$key_file")"
export ANTHROPIC_AUTH_TOKEN

docker_args=(
  run --rm --interactive --tty --init
  # Hardening: no Linux capabilities, no privilege escalation, a read-only
  # root filesystem with scratch space for /tmp and the home directory, and
  # resource limits.
  --cap-drop ALL
  --security-opt no-new-privileges
  --read-only
  --tmpfs "/tmp:rw,exec,size=2g"
  --tmpfs "/home/agent:rw,exec,size=2g,uid=1001,gid=1001"
  --memory 8g
  --cpus 8
  --pids-limit 1024
  # What the agent can see.
  --volume "$workdir:$workdir"
  --workdir "$workdir"
  --volume "$workdir/.claude/plans:$workdir/.claude/plans"
  --volume "$config_dir:$config_dir"
  --env CLAUDE_CONFIG_DIR="$config_dir"
  # Read by the image's entrypoint. MODEL and PROMPT pass through only if
  # set; the entrypoint has the defaults.
  --env ANTHROPIC_AUTH_TOKEN
  --env MODEL
  --env PROMPT
  # The terminal's type and name, so Claude Code adapts to it: colors, key
  # hints (such as which key to hold for a native selection), and which
  # features it probes for.
  --env TERM
  --env COLORTERM
  --env TERM_PROGRAM
  --env TERM_PROGRAM_VERSION
)
for name in "${project_read_only[@]}"; do
  docker_args+=(--volume "$workdir/$name:$workdir/$name:ro")
done

echo "sandbox: mounting $workdir" >&2
exec docker "${docker_args[@]}" "$image" "$@"
