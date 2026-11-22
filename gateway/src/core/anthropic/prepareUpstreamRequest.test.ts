import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messagesRequest } from './anthropicRequests.mock.ts';
import { prepareUpstreamRequest } from './prepareUpstreamRequest.ts';
import type { MessageCreateParams } from './schemas/MessageCreateParams.ts';

const body = messagesRequest as MessageCreateParams;

const upstream = {
  upstreamPath: '/v1/messages',
  upstreamHost: 'llama.internal',
  upstreamPort: 5262,
  upstreamKey: 'llama-key',
};

test("sends the body with only its system message changed, to a user one, to llama-server's path with its key", () => {
  const prepared = prepareUpstreamRequest({ body, ...upstream, rewriteSystemMessages: true });
  const rewritten = {
    ...messagesRequest,
    messages: messagesRequest.messages.map((message) =>
      message.role === 'system' ? { ...message, role: 'user' } : message,
    ),
  };
  assert.equal(prepared.rewrittenMessageCount, 1);
  assert.deepEqual(prepared.upstreamRequestBody, rewritten);
  assert.deepEqual(JSON.parse(prepared.options.body), rewritten);
  const { host, port, method, path, headers } = prepared.options;
  assert.deepEqual(
    [host, port, method, path, headers['authorization']],
    ['llama.internal', 5262, 'POST', '/v1/messages', 'Bearer llama-key'],
  );
});

test('sends the body unchanged when the rewrite is off, and counts none as rewritten', () => {
  const prepared = prepareUpstreamRequest({ body, ...upstream, rewriteSystemMessages: false });
  assert.equal(prepared.rewrittenMessageCount, 0);
  assert.equal(prepared.upstreamRequestBody, body);
  assert.deepEqual(JSON.parse(prepared.options.body), messagesRequest);
});
