import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUpstreamRequestOptions } from '../upstream/buildUpstreamRequestOptions.ts';
import { messagesRequest } from './anthropicRequests.mock.ts';
import { prepareUpstreamRequest } from './prepareUpstreamRequest.ts';
import { rewriteAnthropicSystemMessages } from './rewriteAnthropicSystemMessages.ts';
import type { MessageCreateParams } from './schemas/MessageCreateParams.ts';

// Claude Code's Messages request, with one system message among its four.
const body = messagesRequest as MessageCreateParams;

const upstream = {
  upstreamPath: '/v1/messages',
  upstreamHost: 'llama.internal',
  upstreamPort: 5262,
  upstreamKey: 'llama-key',
};

function optionsFor(upstreamRequestBody: unknown): ReturnType<typeof buildUpstreamRequestOptions> {
  return buildUpstreamRequestOptions({
    host: 'llama.internal',
    port: 5262,
    key: 'llama-key',
    method: 'POST',
    path: '/v1/messages',
    body: upstreamRequestBody,
  });
}

test('rewrites the system messages, counts them, and builds the request to llama-server from that body', () => {
  const upstreamRequestBody = { ...body, messages: rewriteAnthropicSystemMessages(body.messages) };
  assert.deepEqual(prepareUpstreamRequest({ body, ...upstream, rewriteSystemMessages: true }), {
    options: optionsFor(upstreamRequestBody),
    upstreamRequestBody,
    rewrittenMessageCount: 1,
  });
});

test('sends the body as it is when the rewrite is off, and counts none', () => {
  assert.deepEqual(prepareUpstreamRequest({ body, ...upstream, rewriteSystemMessages: false }), {
    options: optionsFor(body),
    upstreamRequestBody: body,
    rewrittenMessageCount: 0,
  });
});
