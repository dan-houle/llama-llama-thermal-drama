#!/usr/bin/env bash
# Starts Claude Code for a local session, inside the ltd-agent image (it's
# the image's entrypoint): the tool list, permission mode, model and prompt
# variant. Claude Code's settings are in /etc/claude-code/managed-settings.json
# (from agent/managed-settings.json); the sandbox around it is set up on the
# Mac by sandbox.sh. Arguments are passed on to claude.
#   MODEL   name sent to the server (default qwen3.6).
#   PROMPT  system prompt variant: simple (default), default or bare.
#   ANTHROPIC_AUTH_TOKEN  a placeholder from compose.yaml, which the gateway
#                         swaps for the server's key.
set -euo pipefail

MODEL="${MODEL:-qwen3.6}"
PROMPT="${PROMPT:-simple}"
: "${ANTHROPIC_AUTH_TOKEN:?not set; start the container with sandbox.sh}"

# Refuse to start outside the sandbox it was built for. A default route means
# the container isn't on the closed network, and checking for one sends nothing
# anywhere. The gateway check only opens a connection, so it adds no log record.
if awk '$2 == "00000000" { found = 1 } END { exit !found }' /proc/net/route; then
  echo "claude-local: this container has a route out, so its network isn't closed; not starting" >&2
  exit 1
fi
if ! timeout 3 bash -c '< /dev/tcp/ltd-gateway/9930' 2> /dev/null; then
  echo "claude-local: can't reach the gateway; start it with docker compose up in the repo root" >&2
  exit 1
fi

# Every alias Claude Code uses (main model, opus, sonnet, haiku for
# background requests, subagents) points at the one served model. These
# depend on MODEL, so they're set here; the same names in the settings file's
# env block would override them.
export ANTHROPIC_MODEL="$MODEL"
export ANTHROPIC_DEFAULT_OPUS_MODEL="$MODEL"
export ANTHROPIC_DEFAULT_SONNET_MODEL="$MODEL"
export ANTHROPIC_DEFAULT_HAIKU_MODEL="$MODEL"
export CLAUDE_CODE_SUBAGENT_MODEL="$MODEL"

claude_args=(
  # The only built-in tools. Left out: Agent (subagents), WebFetch (open
  # internet, and its domain check goes to Anthropic), WebSearch (Anthropic
  # only), and the task, todo and scheduling tools. --tools takes several
  # values, so a flag must follow it to end the list.
  # TODO: add back EnterPlanMode, ExitPlanMode and AskUserQuestion after
  # tuning. Their descriptions are large (EnterPlanMode alone is ~4k chars).
  --tools "Bash,Read,Edit,Write,Glob,Grep"
  # Only MCP servers passed with --mcp-config, which is none.
  --strict-mcp-config
  # Ask before anything that isn't read-only ("Manual"). To skip the prompts,
  # launch with --dangerously-skip-permissions. This flag also stops a session
  # turning bypass on for later ones: it beats defaultMode in the settings
  # file, which the agent can write. Auto mode is disabled in the managed
  # settings.
  --permission-mode manual
  # Ignore the project's .claude/settings.json and settings.local.json, so a
  # repo can't set env values or commands (statusLine, for one) for the
  # session. The user layer is ~/.claude-sandbox/settings.json; managed
  # settings always load and outrank it.
  --setting-sources user
)

case "$PROMPT" in
  simple)
    # Shorter system prompt and tool descriptions, same tools.
    export CLAUDE_CODE_SIMPLE_SYSTEM_PROMPT=1
    ;;
  default)
    # The full system prompt. It must be asked for explicitly: left unset,
    # Claude Code picks the short one for models it doesn't recognize.
    export CLAUDE_CODE_SIMPLE_SYSTEM_PROMPT=0
    ;;
  bare)
    # Minimal prompt; no hooks, CLAUDE.md, memory or system reminders. It
    # reads only ANTHROPIC_API_KEY, and freezes the system prompt only if
    # asked.
    export ANTHROPIC_API_KEY="$ANTHROPIC_AUTH_TOKEN"
    unset ANTHROPIC_AUTH_TOKEN
    claude_args+=(--bare --system-prompt-snapshot on)
    ;;
  *)
    echo "unknown PROMPT '$PROMPT' (expected simple, default or bare)" >&2
    exit 1
    ;;
esac

echo "claude-local: model $MODEL, prompt $PROMPT" >&2
exec claude "${claude_args[@]}" "$@"
