import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeCodeHeaders } from '../anthropic/anthropicRequests.mock.ts';
import { clientRequestHeaderFields } from './clientRequestHeaderFields.ts';

test("keeps Claude Code's own headers, and says whether a token or x-api-key was sent, without their values", () => {
  const fields = clientRequestHeaderFields({
    ...claudeCodeHeaders,
    authorization: 'Bearer client-token',
    'x-api-key': 'llama-key',
  });
  assert.deepEqual(fields, {
    clientRequestHeaders: {
      'user-agent': 'claude-cli/2.1.316 (external, cli)',
      'anthropic-beta': 'claude-code-20250219',
      'x-claude-code-session-id': 'session-1',
      'x-claude-code-prompt-id': 'prompt-1',
      'x-claude-code-request-class': 'main',
      'x-stainless-retry-count': '0',
    },
    hasAuthorization: true,
    hasXApiKey: true,
  });
});

test('says no token or x-api-key was sent when neither was', () => {
  const fields = clientRequestHeaderFields({});
  assert.equal(fields.hasAuthorization, false);
  assert.equal(fields.hasXApiKey, false);
});
