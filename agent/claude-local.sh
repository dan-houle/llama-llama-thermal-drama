#!/usr/bin/env bash
# The ltd-agent image's entrypoint: starts Claude Code with its tool list,
# permission mode, model and prompt variant. Arguments go on to claude.
#   MODEL   name sent to the server (default qwen3.6).
#   PROMPT  system prompt variant: simple (default) or default.
#   ANTHROPIC_AUTH_TOKEN  a placeholder from compose.yaml, which the gateway
#                         swaps for the server's key.
set -euo pipefail

MODEL="${MODEL:-qwen3.6}"
PROMPT="${PROMPT:-simple}"
: "${ANTHROPIC_AUTH_TOKEN:?not set; start the container with sandbox.sh}"

# Refuse to start outside the sandbox it was built for. A default route means a
# network with a way out, and looking for one sends nothing anywhere. The
# gateway and proxy checks only open a connection, so they add no log record.
if awk '$2 == "00000000" { found = 1 } END { exit !found }' /proc/net/route; then
  echo "claude-local: this container has a route out, so its network isn't closed; not starting" >&2
  exit 1
fi
if ! timeout 3 bash -c '< /dev/tcp/ltd-gateway/4283' 2> /dev/null; then
  echo "claude-local: can't reach the gateway; start it with docker compose up in the repo root" >&2
  exit 1
fi
if ! timeout 3 bash -c '< /dev/tcp/ltd-egress/3948' 2> /dev/null; then
  echo "claude-local: can't reach the egress proxy; start it with docker compose up in the repo root" >&2
  exit 1
fi
# The egress proxy's CA, which compose mounts read-only and the managed
# settings point each runtime at. Keep the path in step with both.
egress_ca=/etc/ltd-egress/ca.pem
if [[ ! -s "$egress_ca" ]]; then
  echo "claude-local: no egress CA certificate at $egress_ca; start the proxy with docker compose up in the repo root" >&2
  exit 1
fi

# Every alias Claude Code uses points at the one served model. These depend on
# MODEL, so they're set here; the same names in the settings file's env block
# would override them.
export ANTHROPIC_MODEL="$MODEL"
export ANTHROPIC_DEFAULT_FABLE_MODEL="$MODEL"
export ANTHROPIC_DEFAULT_OPUS_MODEL="$MODEL"
export ANTHROPIC_DEFAULT_SONNET_MODEL="$MODEL"
export ANTHROPIC_DEFAULT_HAIKU_MODEL="$MODEL"
export CLAUDE_CODE_SUBAGENT_MODEL="$MODEL"

claude_args=(
  # The only built-in tools. Left out: Agent (subagents), WebFetch (open
  # internet, and its domain check goes to Anthropic), WebSearch (Anthropic
  # only), the task, todo and scheduling tools, and Glob and Grep.
  # --tools takes several values, so a flag must follow it to end the list.
  # TODO: add back EnterPlanMode, ExitPlanMode and AskUserQuestion after
  # tuning. Their descriptions are large (EnterPlanMode alone is ~4k chars).
  --tools "Bash,Read,Edit,Write"
  # Only MCP servers passed with --mcp-config, which is none.
  --strict-mcp-config
  # Accept edits in the project, and ask before commands that run code and
  # anything outside it. This flag beats defaultMode in the settings file.
  --permission-mode acceptEdits
  # Add bypass to the modes Shift+Tab cycles through, without starting in it.
  --allow-dangerously-skip-permissions
  # Ignore the project's .claude/settings.json and settings.local.json, so a
  # repo can't set env values or commands (statusLine, for one) for the
  # session. The user layer is ~/.claude-sandbox/settings.json, read-only here;
  # managed settings always load and outrank it.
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
  *)
    echo "unknown PROMPT '$PROMPT' (expected simple or default)" >&2
    exit 1
    ;;
esac

echo "claude-local: model $MODEL, prompt $PROMPT" >&2
exec claude "${claude_args[@]}" "$@"
