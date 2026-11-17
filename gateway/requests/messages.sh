#!/bin/sh
# A Messages request shaped like Claude Code 2.1.316's, with made-up IDs and a
# placeholder token. Run `pnpm start` first; pass a port to use another.
set -eu
port="${1:-4283}"

curl -sS -w '\nstatus %{http_code}\n' "http://localhost:$port/anthropic/v1/messages?beta=true" \
  -H 'anthropic-version: 2023-06-01' \
  -H 'anthropic-beta: claude-code-20250219,interleaved-thinking-2025-05-14,effort-2025-11-24' \
  -H 'authorization: Bearer ltd-sandbox-placeholder' \
  -H 'content-type: application/json' \
  -H 'user-agent: claude-cli/2.1.316 (external, cli)' \
  -H 'x-app: cli' \
  -H 'x-claude-code-request-class: main' \
  -H 'x-claude-code-session-id: 00000000-0000-4000-8000-000000000001' \
  -H 'x-claude-code-prompt-id: 00000000-0000-4000-8000-000000000002' \
  -H 'x-claude-code-prev-tool-durations: Read=12' \
  -H 'x-stainless-retry-count: 0' \
  --data-binary @- <<'JSON'
{
  "model": "qwen3.6",
  "max_tokens": 32000,
  "stream": true,
  "metadata": { "user_id": "user-1" },
  "system": [
    {
      "type": "text",
      "text": "You are a coding assistant.",
      "cache_control": { "type": "ephemeral" }
    }
  ],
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
  ],
  "messages": [
    { "role": "user", "content": "Read the README." },
    { "role": "system", "content": "<system-reminder>Today is 2026-11-09.</system-reminder>" },
    {
      "role": "assistant",
      "content": [
        { "type": "thinking", "thinking": "I'll read it.", "signature": "" },
        { "type": "text", "text": "Reading it." },
        { "type": "tool_use", "id": "toolu_1", "name": "Read", "input": { "file_path": "README.md" } }
      ]
    },
    {
      "role": "user",
      "content": [
        {
          "type": "tool_result",
          "tool_use_id": "toolu_1",
          "content": "# Project",
          "is_error": false,
          "cache_control": { "type": "ephemeral" }
        },
        { "type": "text", "text": "Summarize it." }
      ]
    }
  ]
}
JSON
