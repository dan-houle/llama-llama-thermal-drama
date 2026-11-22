import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { pino, type Logger } from 'pino';
import {
  claudeCodeHeaders,
  countTokensRequest,
  messagesRequest,
  minimalRequest,
} from '../core/anthropic/anthropicRequests.mock.ts';
import type { GatewayEnv } from '../handlers/types/GatewayEnv.ts';

// Each route's forwarding, which answers 200 with no body, so a test checks what the route passes
// it.
const forwardAnthropicRequest = mock.fn<
  (request: {
    body: unknown;
    logger: Logger;
    clientLeftSignal: AbortSignal;
    upstreamPath: string;
    upstreamHost: string;
    upstreamPort: number;
    upstreamKey: string;
    rewriteSystemMessages: boolean;
  }) => Promise<Response>
>(async () => new Response(null, { status: 200 }));
mock.module('../handlers/forwardAnthropicRequest.ts', { exports: { forwardAnthropicRequest } });
// Imported after the mock, so it gets it.
const { buildAnthropicMessagesRoutes } = await import('./buildAnthropicMessagesRoutes.ts');

// The group mounted as buildApp mounts it, with the logger logRequests would give each request.
const logger = pino({ level: 'silent' });
const app = new Hono<GatewayEnv>();
app.use(async (c, next) => {
  c.set('logger', logger);
  await next();
});
app.route(
  '/anthropic/v1/messages',
  buildAnthropicMessagesRoutes({
    clientToken: 'client-token',
    maxBodyBytes: 64 * 1024,
    upstreamHost: 'llama.internal',
    upstreamPort: 5262,
    upstreamKey: 'llama-key',
    rewriteSystemMessages: true,
  }),
);

beforeEach(() => {
  forwardAnthropicRequest.mock.resetCalls();
});

const messagesUrl = '/anthropic/v1/messages';
const countTokensUrl = '/anthropic/v1/messages/count_tokens';
const headersWithoutToken = {
  host: 'localhost:4283',
  'content-type': 'application/json',
  'anthropic-version': '2023-06-01',
};
const goodHeaders = { ...headersWithoutToken, authorization: 'Bearer client-token' };

async function post(
  url: string,
  body: string,
  headers: Record<string, string> = goodHeaders,
): Promise<[number, string]> {
  const response = await app.request(url, { method: 'POST', headers, body });
  return [response.status, await response.text()];
}

test('checks each POST in order: token, content type, size, query, headers, then the body', async () => {
  const body = JSON.stringify(minimalRequest);
  const cases: [string, string, Record<string, string>, number, RegExp][] = [
    [messagesUrl, body, headersWithoutToken, 401, /^Unauthorized$/],
    [messagesUrl, body, { ...goodHeaders, 'content-type': 'text/plain' }, 415, /^Content-Type/],
    [messagesUrl, 'x'.repeat(64 * 1024 + 1), goodHeaders, 413, /^Payload Too Large$/],
    [`${messagesUrl}?beta=false`, '{}', goodHeaders, 400, /^query\/beta /],
    [messagesUrl, '{}', { ...goodHeaders, 'anthropic-version': 'x' }, 400, /^headers\//],
    [countTokensUrl, body, goodHeaders, 400, /^body\/max_tokens /],
  ];
  for (const [url, sent, headers, status, text] of cases) {
    const [answeredStatus, answeredText] = await post(url, sent, headers);
    assert.equal(answeredStatus, status, `${url} ${answeredText}`);
    assert.match(answeredText, text);
  }
  assert.equal(forwardAnthropicRequest.mock.callCount(), 0);
});

test("forwards each route's checked body to llama-server's route of the same path, with the settings", async () => {
  assert.deepEqual(await post(`${messagesUrl}?beta=true`, JSON.stringify(messagesRequest)), [
    200,
    '',
  ]);
  assert.deepEqual(await post(countTokensUrl, JSON.stringify(countTokensRequest)), [200, '']);
  assert.deepEqual(
    forwardAnthropicRequest.mock.calls.map((call) => {
      const { body, upstreamPath, upstreamHost, upstreamPort, upstreamKey, rewriteSystemMessages } =
        call.arguments[0];
      return { body, upstreamPath, upstreamHost, upstreamPort, upstreamKey, rewriteSystemMessages };
    }),
    [messagesRequest, countTokensRequest].map((body, index) => ({
      body,
      upstreamPath: index === 0 ? '/v1/messages' : '/v1/messages/count_tokens',
      upstreamHost: 'llama.internal',
      upstreamPort: 5262,
      upstreamKey: 'llama-key',
      rewriteSystemMessages: true,
    })),
  );
});

test("passes the request's logger, and its signal, which aborts when the client leaves", async () => {
  const clientLeft = new AbortController();
  await app.request(
    new Request(`http://localhost${messagesUrl}`, {
      method: 'POST',
      headers: goodHeaders,
      body: JSON.stringify(minimalRequest),
      signal: clientLeft.signal,
    }),
  );
  const forwarded = forwardAnthropicRequest.mock.calls.at(-1)?.arguments[0];
  assert.equal(forwarded?.logger, logger);
  assert.equal(forwarded?.clientLeftSignal.aborted, false);
  clientLeft.abort();
  assert.equal(forwarded?.clientLeftSignal.aborted, true);
});

test('accepts the requests and headers Claude Code sends, on both routes', async () => {
  const headers = { ...goodHeaders, ...claudeCodeHeaders };
  for (const [url, body] of [
    [`${messagesUrl}?beta=true`, messagesRequest],
    [`${countTokensUrl}?beta=true`, countTokensRequest],
  ] as const) {
    assert.deepEqual(await post(url, JSON.stringify(body), headers), [200, ''], url);
  }
});

test('checks a POST to another path in the group, then answers 404, and answers 404 to other methods', async () => {
  assert.equal((await post(`${messagesUrl}/other`, '{}', headersWithoutToken))[0], 401);
  assert.equal((await post(`${messagesUrl}/other`, JSON.stringify(minimalRequest)))[0], 404);
  for (const method of ['GET', 'OPTIONS']) {
    const response = await app.request(messagesUrl, { method, headers: headersWithoutToken });
    assert.equal(response.status, 404, method);
  }
  assert.equal(forwardAnthropicRequest.mock.callCount(), 0);
});
