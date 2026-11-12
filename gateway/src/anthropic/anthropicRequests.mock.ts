// Requests shaped like Claude Code 2.1.316's, from the fields, roles and block types in its logged
// requests, with made-up content.

export const tool = {
  name: 'Read',
  description: 'Reads a file.',
  input_schema: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: { file_path: { type: 'string' } },
    required: ['file_path'],
    additionalProperties: false,
  },
};

export const messagesRequest = {
  model: 'qwen3.6',
  max_tokens: 32000,
  stream: true,
  metadata: { user_id: 'user-1' },
  system: [
    {
      type: 'text',
      text: 'You are a coding assistant.',
      cache_control: { type: 'ephemeral' },
    },
  ],
  tools: [tool],
  messages: [
    { role: 'user', content: 'Read the README.' },
    { role: 'system', content: '<system-reminder>…</system-reminder>' },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: "I'll read it.", signature: '' },
        { type: 'text', text: 'Reading it.' },
        {
          type: 'tool_use',
          id: 'toolu_1',
          name: 'Read',
          input: { file_path: 'README.md' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'toolu_1',
          content: '# Project',
          is_error: false,
          cache_control: { type: 'ephemeral' },
        },
        { type: 'text', text: 'Summarize it.' },
      ],
    },
  ],
};

// /context counts each part of the context on its own, with no tools.
export const countTokensRequest = {
  model: 'qwen3.6',
  messages: [{ role: 'user', content: 'Contents of CLAUDE.md' }],
  tools: [],
};

// And the tools, with a placeholder message.
export const countToolsRequest = {
  model: 'qwen3.6',
  messages: [{ role: 'user', content: 'foo' }],
  tools: [tool],
};

// The least the Messages route accepts.
export const minimalRequest = {
  model: 'qwen3.6',
  max_tokens: 1024,
  messages: [{ role: 'user', content: 'Hello' }],
};

// Headers the gateway reads or logs, and two it doesn't, without the token and version.
export const claudeCodeHeaders = {
  'anthropic-beta': 'claude-code-20250219',
  'user-agent': 'claude-cli/2.1.316 (external, cli)',
  'x-app': 'cli',
  'x-claude-code-session-id': 'session-1',
  'x-claude-code-prompt-id': 'prompt-1',
  'x-claude-code-request-class': 'main',
  'x-stainless-os': 'Linux',
  'x-stainless-retry-count': '0',
};

export function withMessage(base: object, message: object): object {
  return { ...base, messages: [message] };
}
