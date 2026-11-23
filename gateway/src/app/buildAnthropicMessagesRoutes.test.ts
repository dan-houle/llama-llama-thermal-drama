import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import type { Logger } from 'ltd-logger/types/Logger';
import {
  claudeCodeHeaders,
  countTokensRequest,
  messagesRequest,
  minimalRequest,
} from '../core/anthropic/anthropicRequests.mock.ts';
import type { GatewayEnv } from '../handlers/types/GatewayEnv.ts';
import { buildLoggerMock } from '../log/Logger.mock.ts';

// Answers 200 with no body, so a test checks what the route passes it.
const forwardAnthropicRequest = mock.fn<
  (request: {
    body: unknown;
    logger: Logger;
    reqId: string;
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

// The group mounted as buildApp mounts it, with the reqId and logger assignRequestId and
// logRequests would set.
const logger = buildLoggerMock();
const app = new Hono<GatewayEnv>();
app.use(async (c, next) => {
  c.set('reqId', 'request-1');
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
  // Each case fails its own check and every later one, so the answer comes from the first check
  // that runs.
  const tooLarge = 'x'.repeat(64 * 1024 + 1);
  const failsEveryHeaderCheck = {
    host: 'localhost:4283',
    'content-type': 'text/plain',
    'anthropic-version': 'x',
  };
  const withToken = { ...failsEveryHeaderCheck, authorization: 'Bearer client-token' };
  const withJson = { ...withToken, 'content-type': 'application/json' };
  const badQueryUrl = `${messagesUrl}?beta=false`;
  const cases: [string, string, Record<string, string>, number, RegExp][] = [
    [badQueryUrl, tooLarge, failsEveryHeaderCheck, 401, /^Unauthorized$/],
    [badQueryUrl, tooLarge, withToken, 415, /^Content-Type/],
    [badQueryUrl, tooLarge, withJson, 413, /^Payload Too Large$/],
    [badQueryUrl, '{}', withJson, 400, /^query\/beta /],
    [messagesUrl, '{}', withJson, 400, /^headers\//],
    [countTokensUrl, JSON.stringify(minimalRequest), goodHeaders, 400, /^body\/max_tokens /],
  ];
  for (const [url, sent, headers, status, text] of cases) {
    const [answeredStatus, answeredText] = await post(url, sent, headers);
    assert.equal(answeredStatus, status, `${url} ${answeredText}`);
    assert.match(answeredText, text);
  }
  assert.equal(forwardAnthropicRequest.mock.callCount(), 0);
});

test('refuses a body declared over the limit from its Content-Length alone', async () => {
  const headers = { ...goodHeaders, 'content-length': String(64 * 1024 + 1) };
  assert.deepEqual(await post(messagesUrl, '{}', headers), [413, 'Payload Too Large']);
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

test("passes the logger, the request's reqId, and its signal, which aborts when the client leaves", async () => {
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
  assert.equal(forwarded?.reqId, 'request-1');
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
