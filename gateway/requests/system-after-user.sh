#!/bin/sh
# A Messages request with a system message after the user's, the shape of
# every Claude Code session's first request. With the rewrite on, llama-server
# gets two user messages in a row. Only the system message gives the codename,
# so a reply that knows it saw the reminder. Made-up IDs and a placeholder
# token. Run `pnpm start` first; pass a port to use another.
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
  -H 'x-claude-code-prompt-id: 00000000-0000-4000-8000-000000000003' \
  -H 'x-stainless-retry-count: 0' \
  --data-binary @- <<'JSON'
{
  "model": "qwen3.6",
  "max_tokens": 2048,
  "stream": false,
  "system": [{ "type": "text", "text": "You are a coding assistant." }],
  "messages": [
    { "role": "user", "content": "What is this project's codename? Answer in one line." },
    { "role": "system", "content": "This project's codename is Bluefin." }
  ]
}
JSON
