import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { PassThrough } from 'node:stream';
import { inspect } from 'node:util';
import type { HttpBindings } from '@hono/node-server';
import { countTokensRequest, messagesRequest } from '../core/anthropic/anthropicRequests.mock.ts';
import { defaults } from '../config/defaults.ts';
import type { UpstreamRequestOptions } from '../core/upstream/types/UpstreamRequestOptions.ts';
import { buildLoggerMock } from '../log/Logger.mock.ts';

// llama-server answers each request with an empty JSON body, unless a test says otherwise.
const requestUpstream = mock.fn<
  (options: UpstreamRequestOptions, signal: AbortSignal) => Promise<IncomingMessage>
>(async () => upstreamResponse(200));
mock.module('../upstream/requestUpstream.ts', { exports: { requestUpstream } });
// Imported after the mock, so the app gets it.
const { buildApp } = await import('./buildApp.ts');

// A response llama-server has sent in full, with the fields sendUpstreamRequest reads.
function upstreamResponse(statusCode: number): IncomingMessage {
  const upstream = Object.assign(new PassThrough(), {
    statusCode,
    headers: { 'content-type': 'application/json' },
    complete: true,
  });
  upstream.end('{}');
  return upstream as unknown as IncomingMessage;
}

const config = { ...defaults, UPSTREAM_API_KEY: 'llama-key' };
const app = buildApp({ config, logger: buildLoggerMock() });

const auth = { authorization: `Bearer ${defaults.GATEWAY_CLIENT_TOKEN}` };
const version = { 'anthropic-version': '2023-06-01' };
const json = { 'content-type': 'application/json' };
const messagesUrl = '/anthropic/v1/messages';
const countTokensUrl = '/anthropic/v1/messages/count_tokens';

// node-server's request and response, with only what logRequests reads. The response never
// closes, so no request logs request completed.
function nodeBindings(url: string): HttpBindings {
  const incoming = { url, socket: { remoteAddress: '192.0.2.1', remotePort: 50000 } };
  return { incoming, outgoing: new EventEmitter() } as unknown as HttpBindings;
}

// Every call the app made to the logger, at any level.
function loggedCalls(
  logger: ReturnType<typeof buildLoggerMock>,
): [Record<string, unknown>, string][] {
  const levels = [logger.trace, logger.debug, logger.info, logger.warn, logger.error, logger.fatal];
  return levels.flatMap((level) => level.mock.calls.map((call) => call.arguments));
}

async function send(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string },
  sentTo = app,
): Promise<Response> {
  const { method = 'POST', headers = {}, body } = init;
  return await sentTo.request(
    url,
    { method, headers: { host: 'localhost:4283', ...headers }, body: body ?? null },
    nodeBindings(url),
  );
}

test('limits the body to GATEWAY_MAX_BODY_MB, in MiB', async () => {
  const smallApp = buildApp({
    config: { ...config, GATEWAY_MAX_BODY_MB: 1 },
    logger: buildLoggerMock(),
  });
  const headers = { ...auth, ...version, ...json };
  const bodyOfLength = (length: number): string => {
    const empty = JSON.stringify({
      ...countTokensRequest,
      messages: [{ role: 'user', content: '' }],
    });
    return JSON.stringify({
      ...countTokensRequest,
      messages: [{ role: 'user', content: 'x'.repeat(length - empty.length) }],
    });
  };
  const under = await send(countTokensUrl, { headers, body: bodyOfLength(1024 * 1024) }, smallApp);
  const over = await send(
    countTokensUrl,
    { headers, body: bodyOfLength(1024 * 1024 + 1) },
    smallApp,
  );
  assert.deepEqual([under.status, over.status], [200, 413]);
});

test('answers a preflight 404, without CORS headers', async () => {
  const response = await send(messagesUrl, {
    method: 'OPTIONS',
    headers: {
      origin: 'https://evil.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,anthropic-version,content-type',
    },
  });
  assert.equal(response.status, 404);
  assert.deepEqual(
    [...response.headers.keys()].filter((name) => name.startsWith('access-control-')),
    [],
  );
});

test('checks the host before the token', async () => {
  const response = await send(messagesUrl, {
    headers: { ...version, ...json, host: 'evil.example' },
    body: '{}',
  });
  assert.equal(response.status, 404);
});

test('answers 404 to a path no route has, with or without the token', async () => {
  for (const headers of [{}, auth]) {
    const response = await send('/anthropic/slots', { headers: { ...headers, ...json } });
    assert.equal(response.status, 404, JSON.stringify(headers));
  }
});

test('gives every line of a request the same new UUIDv7 as its reqId', async () => {
  const logger = buildLoggerMock();
  await send(
    `${countTokensUrl}?beta=true`,
    { headers: { ...auth, ...version, ...json }, body: JSON.stringify(countTokensRequest) },
    buildApp({ config, logger }),
  );
  const reqIds = new Set(loggedCalls(logger).map(([fields]) => fields['reqId']));
  assert.equal(reqIds.size, 1);
  assert.match(
    String([...reqIds][0]),
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
});

test('answers and logs errors through answerError', async () => {
  const logger = buildLoggerMock();
  const response = await send(
    messagesUrl,
    {
      headers: { ...auth, ...version, ...json },
      body: JSON.stringify({ ...messagesRequest, model: 42 }),
    },
    buildApp({ config, logger }),
  );
  assert.deepEqual([response.status, await response.text()], [400, 'body/model must be string']);
  assert.ok(
    logger.info.mock.calls.some((call) => call.arguments[1] === 'body/model must be string'),
  );
});

test("never logs llama-server's key, even at trace", async () => {
  const key = 'llama-key-never-logged';
  const logger = buildLoggerMock();
  const keyedApp = buildApp({ config: { ...config, UPSTREAM_API_KEY: key }, logger });
  const headers = { ...auth, ...version, ...json };

  // A rewritten body, logged whole at trace; count_tokens; the key sent as the client's token and
  // as x-api-key; and llama-server refusing the key.
  await send(messagesUrl, { headers, body: JSON.stringify(messagesRequest) }, keyedApp);
  const sent = requestUpstream.mock.calls.at(-1)?.arguments[0];
  assert.equal(sent?.headers['authorization'], `Bearer ${key}`);
  await send(countTokensUrl, { headers, body: JSON.stringify(countTokensRequest) }, keyedApp);
  await send(
    messagesUrl,
    {
      headers: { ...headers, authorization: `Bearer ${key}`, 'x-api-key': key },
      body: JSON.stringify(messagesRequest),
    },
    keyedApp,
  );
  requestUpstream.mock.mockImplementationOnce(async () => upstreamResponse(401));
  const refused = await send(
    messagesUrl,
    { headers, body: JSON.stringify(messagesRequest) },
    keyedApp,
  );
  assert.equal(refused.status, 502);

  assert.ok(logger.trace.mock.calls.some((call) => call.arguments[1] === 'upstream request body'));
  // inspect writes errors out, with their messages and stacks, where JSON.stringify writes {}. With
  // no limits, it writes every string and array whole.
  const logged = inspect(loggedCalls(logger), {
    depth: Infinity,
    maxStringLength: Infinity,
    maxArrayLength: Infinity,
  });
  assert.ok(!logged.includes(key));
});
