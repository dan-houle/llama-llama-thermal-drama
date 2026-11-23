import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messagesRequest } from './anthropicRequests.mock.ts';
import { prepareUpstreamRequestBody } from './prepareUpstreamRequestBody.ts';
import { rewriteAnthropicSystemMessages } from './rewriteAnthropicSystemMessages.ts';
import type { MessageCreateParams } from './schemas/MessageCreateParams.ts';

// One of its four messages is a system message.
const body = messagesRequest as MessageCreateParams;

test('rewrites the system messages and counts them', () => {
  assert.deepEqual(prepareUpstreamRequestBody({ body, rewriteSystemMessages: true }), {
    upstreamRequestBody: { ...body, messages: rewriteAnthropicSystemMessages(body.messages) },
    rewrittenMessageCount: 1,
  });
});

test('leaves the body as it is when the rewrite is off, and counts none', () => {
  assert.deepEqual(prepareUpstreamRequestBody({ body, rewriteSystemMessages: false }), {
    upstreamRequestBody: body,
    rewrittenMessageCount: 0,
  });
});
