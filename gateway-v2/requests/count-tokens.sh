#!/bin/sh
# A count_tokens request shaped like the ones /context sends: a placeholder
# message and the tools. Made-up IDs and a placeholder token. Run `pnpm start`
# first; pass a port to use another.
set -eu
port="${1:-9929}"

curl -sS -w '\nstatus %{http_code}\n' "http://localhost:$port/anthropic/v1/messages/count_tokens?beta=true" \
  -H 'anthropic-version: 2023-06-01' \
  -H 'anthropic-beta: claude-code-20250219,interleaved-thinking-2025-05-14,token-counting-2024-11-01' \
  -H 'authorization: Bearer ltd-sandbox-placeholder' \
  -H 'content-type: application/json' \
  -H 'user-agent: claude-cli/2.1.316 (external, cli)' \
  -H 'x-app: cli' \
  -H 'x-claude-code-request-class: auxiliary' \
  -H 'x-claude-code-session-id: 00000000-0000-4000-8000-000000000001' \
  -H 'x-stainless-retry-count: 0' \
  --data-binary @- <<'JSON'
{
  "model": "qwen3.6",
  "messages": [{ "role": "user", "content": "foo" }],
  "tools": [
    {
      "name": "Read",
      "description": "Reads a file.",
      "input_schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": { "file_path": { "type": "string" } },
        "required": ["file_path"],
        "additionalProperties": false
      }
    }
  ]
}
JSON
