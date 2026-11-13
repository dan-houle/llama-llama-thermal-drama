#!/bin/sh
# Like system-after-user.sh, but the system message is text blocks, one with
# cache_control. The rewrite wraps them in two more blocks for the tags. Only
# the system message gives the codename and date, so a reply with both saw
# every block. Made-up IDs and a placeholder token. Run `pnpm start` first;
# pass a port to use another.
set -eu
port="${1:-9930}"

curl -sS -w '\nstatus %{http_code}\n' "http://localhost:$port/anthropic/v1/messages?beta=true" \
  -H 'anthropic-version: 2023-06-01' \
  -H 'authorization: Bearer ltd-sandbox-placeholder' \
  -H 'content-type: application/json' \
  -H 'user-agent: claude-cli/2.1.316 (external, cli)' \
  -H 'x-app: cli' \
  -H 'x-claude-code-request-class: main' \
  -H 'x-claude-code-session-id: 00000000-0000-4000-8000-000000000001' \
  -H 'x-claude-code-prompt-id: 00000000-0000-4000-8000-000000000004' \
  -H 'x-stainless-retry-count: 0' \
  --data-binary @- <<'JSON'
{
  "model": "qwen3.6",
  "max_tokens": 2048,
  "stream": false,
  "system": [{ "type": "text", "text": "You are a coding assistant." }],
  "messages": [
    {
      "role": "user",
      "content": "What are this project's codename and release date? Answer in one line."
    },
    {
      "role": "system",
      "content": [
        { "type": "text", "text": "This project's codename is Bluefin." },
        {
          "type": "text",
          "text": "Its release date is 2026-12-01.",
          "cache_control": { "type": "ephemeral" }
        }
      ]
    }
  ]
}
JSON
