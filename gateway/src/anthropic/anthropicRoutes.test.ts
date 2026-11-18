import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type LightMyRequestResponse,
} from 'fastify';
import { defaults } from '../config/defaults.ts';
import type { UpstreamRequestOptions } from '../upstream/types/UpstreamRequestOptions.ts';
import {
  claudeCodeHeaders,
  countTokensRequest,
  countToolsRequest,
  messagesRequest,
  minimalRequest,
  withMessage,
} from './anthropicRequests.mock.ts';

// Answers 200 with no body, so a test checks the options each route would send upstream.
const sendUpstreamRequest = mock.fn<
  (reply: FastifyReply, options: UpstreamRequestOptions) => Promise<FastifyReply>
>(async (reply) => reply.send());
mock.module('../upstream/sendUpstreamRequest.ts', { exports: { sendUpstreamRequest } });
// Imported after the mock, so it gets it.
const { anthropicRoutes } = await import('./anthropicRoutes.ts');

// The routes alone on a bare app, without buildApp's prefix or host check, fresh for each test.
let app: FastifyInstance;
// Everything the app logs, parsed.
const logLines: Record<string, unknown>[] = [];

function buildRoutesApp(rewriteSystemMessages: boolean): FastifyInstance {
  const routesApp = Fastify({
    logger: {
      level: 'trace',
      stream: { write: (line: string) => logLines.push(JSON.parse(line)) },
    },
  });

  routesApp.decorate('config', {
    ...defaults,
    GATEWAY_CLIENT_TOKEN: 'client-token',
    UPSTREAM_HOST: 'llama.internal',
    UPSTREAM_PORT: 5262,
    UPSTREAM_API_KEY: 'llama-key',
    GATEWAY_REWRITE_SYSTEM_MESSAGES: rewriteSystemMessages,
  });
  routesApp.register(anthropicRoutes);
  return routesApp;
}

beforeEach(() => {
  sendUpstreamRequest.mock.resetCalls();
  logLines.length = 0;
  app = buildRoutesApp(true);
});

afterEach(() => app.close());

function loggedWith(msg: string): Record<string, unknown>[] {
  return logLines.filter((line) => line['msg'] === msg);
}

// The options each request was forwarded with, in order.
function forwarded(): UpstreamRequestOptions[] {
  return sendUpstreamRequest.mock.calls.map((call) => call.arguments[1]);
}

function lastForwardedBody(): unknown {
  return JSON.parse(forwarded().at(-1)?.body ?? 'null');
}

const auth = { authorization: 'Bearer client-token' };

async function post(
  url: string,
  payload: object,
  headers: Record<string, string> = {},
): Promise<LightMyRequestResponse> {
  return await app.inject({
    method: 'POST',
    url,
    headers: { ...auth, 'anthropic-version': '2023-06-01', ...headers },
    payload,
  });
}

async function assertForwardedUnchanged(path: string, payload: object): Promise<void> {
  const response = await post(path, payload);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(lastForwardedBody(), payload);
}

test("forwards each route to llama-server's path, without the query, with llama-server's address and key", async () => {
  await post('/v1/messages?beta=true', messagesRequest);
  await post('/v1/messages/count_tokens?beta=true', countTokensRequest);
  assert.deepEqual(
    forwarded().map(({ host, port, method, path, headers }) => [
      host,
      port,
      method,
      path,
      headers['authorization'],
    ]),
    [
      ['llama.internal', 5262, 'POST', '/v1/messages', 'Bearer llama-key'],
      ['llama.internal', 5262, 'POST', '/v1/messages/count_tokens', 'Bearer llama-key'],
    ],
  );
});

test("forwards a Messages request shaped like Claude Code's with only its system message changed, to a user one", async () => {
  const response = await post('/v1/messages?beta=true', messagesRequest);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(lastForwardedBody(), {
    ...messagesRequest,
    messages: messagesRequest.messages.map((message) =>
      message.role === 'system' ? { ...message, role: 'user' } : message,
    ),
  });
});

test('rewrites a system message on count_tokens too', async () => {
  const response = await post(
    '/v1/messages/count_tokens',
    withMessage(countTokensRequest, { role: 'system', content: 'Hi' }),
  );
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(
    lastForwardedBody(),
    withMessage(countTokensRequest, {
      role: 'user',
      content: '<system-reminder>\nHi\n</system-reminder>',
    }),
  );
});

test('forwards system messages unchanged when the rewrite is off, and counts none as rewritten', async () => {
  await app.close();
  app = buildRoutesApp(false);
  await assertForwardedUnchanged('/v1/messages?beta=true', messagesRequest);
  await assertForwardedUnchanged(
    '/v1/messages/count_tokens',
    withMessage(countTokensRequest, { role: 'system', content: 'Hi' }),
  );
  assert.deepEqual(
    loggedWith('upstream request').map((line) => line['rewrittenMessages']),
    [0, 0],
  );
  assert.deepEqual(loggedWith('upstream request body'), []);
});

test("forwards count_tokens requests shaped like Claude Code's unchanged", async () => {
  await assertForwardedUnchanged('/v1/messages/count_tokens?beta=true', countTokensRequest);
  await assertForwardedUnchanged('/v1/messages/count_tokens?beta=true', countToolsRequest);
});

test('refuses a header, query or body its schema refuses, and forwards none of them', async () => {
  const cases: [string, string, Record<string, string>, object][] = [
    ['a header', '/v1/messages', { 'x-stainless-retry-count': 'one' }, minimalRequest],
    ['a query', '/v1/messages?beta=false', {}, minimalRequest],
    ['a Messages body', '/v1/messages', {}, { ...minimalRequest, extra: 1 }],
    [
      'a count_tokens body',
      '/v1/messages/count_tokens',
      {},
      { ...countTokensRequest, max_tokens: 1024 },
    ],
  ];
  for (const [label, url, headers, payload] of cases) {
    const response = await post(url, payload, headers);
    assert.equal(response.statusCode, 400, label);
  }
  assert.deepEqual(forwarded(), []);
});

test('accepts the headers Claude Code sends, on both routes', async () => {
  for (const [url, payload] of [
    ['/v1/messages', minimalRequest],
    ['/v1/messages/count_tokens', countTokensRequest],
  ] as const) {
    const response = await post(url, payload, claudeCodeHeaders);
    assert.equal(response.statusCode, 200, `${url} ${response.body}`);
  }
});

test("logs the client's body at trace, including one the schema refuses", async () => {
  const refused = { ...minimalRequest, extra: 1 };
  await post('/v1/messages', messagesRequest);
  await post('/v1/messages', refused);
  const lines = loggedWith('client request body');
  assert.deepEqual(
    lines.map((line) => line['clientRequestBody']),
    [messagesRequest, refused],
  );
  // pino's numbers: 10 is trace.
  assert.deepEqual(
    lines.map((line) => line['level']),
    [10, 10],
  );
});

test('logs the body sent upstream at trace only when it rewrote system messages, on both routes', async () => {
  await post('/v1/messages', minimalRequest);
  assert.deepEqual(loggedWith('upstream request body'), []);

  await post('/v1/messages', messagesRequest);
  await post(
    '/v1/messages/count_tokens',
    withMessage(countTokensRequest, { role: 'system', content: 'Hi' }),
  );
  const [, messagesBody, countTokensBody] = forwarded().map((options) => JSON.parse(options.body));
  const lines = loggedWith('upstream request body');
  assert.deepEqual(
    lines.map((line) => [line['rewrittenMessages'], line['upstreamRequestBody']]),
    [
      [1, messagesBody],
      [1, countTokensBody],
    ],
  );
  assert.deepEqual(
    lines.map((line) => line['level']),
    [10, 10],
  );
});

test('logs each upstream request at debug with counts and no body, on both routes', async () => {
  await post('/v1/messages', messagesRequest);
  await post('/v1/messages/count_tokens', countTokensRequest);
  const sentBodies = forwarded().map((options) => options.body);
  const lines = loggedWith('upstream request');
  assert.deepEqual(
    lines.map(({ level, path, bytes, model, messages, rewrittenMessages }) => ({
      level,
      path,
      bytes,
      model,
      messages,
      rewrittenMessages,
    })),
    [
      {
        level: 20,
        path: '/v1/messages',
        bytes: Buffer.byteLength(sentBodies[0] ?? ''),
        model: 'qwen3.6',
        messages: 4,
        rewrittenMessages: 1,
      },
      {
        level: 20,
        path: '/v1/messages/count_tokens',
        bytes: Buffer.byteLength(sentBodies[1] ?? ''),
        model: 'qwen3.6',
        messages: 1,
        rewrittenMessages: 0,
      },
    ],
  );
  // pino's own fields and the counts, so no body or headers.
  for (const line of lines) {
    assert.deepEqual(Object.keys(line).sort(), [
      'bytes',
      'hostname',
      'level',
      'messages',
      'model',
      'msg',
      'path',
      'pid',
      'reqId',
      'rewrittenMessages',
      'time',
    ]);
  }
});
