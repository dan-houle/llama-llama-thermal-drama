import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { defaults } from '../config/defaults.ts';
import { LlamaServer } from '../upstream/LlamaServer.mock.ts';
import {
  countTokensRequest,
  countToolsRequest,
  messagesRequest,
  minimalRequest,
  withMessage,
} from './anthropicRequests.mock.ts';
import { anthropicRoutes } from './anthropicRoutes.ts';

// Echoes each body back, so an accepted request's response is what llama-server received.
const llama = new LlamaServer();
before(() => llama.start());
after(() => llama.stop());

// The routes alone on a bare app, without buildApp's prefix, host check or error handler, fresh for
// each test.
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
    UPSTREAM_HOST: '127.0.0.1',
    UPSTREAM_PORT: llama.port,
    UPSTREAM_API_KEY: 'llama-key',
    GATEWAY_REWRITE_SYSTEM_MESSAGES: rewriteSystemMessages,
  });
  routesApp.register(anthropicRoutes);
  return routesApp;
}

beforeEach(() => {
  llama.requests.length = 0;
  logLines.length = 0;
  app = buildRoutesApp(true);
});

afterEach(() => app.close());

function loggedWith(msg: string): Record<string, unknown>[] {
  return logLines.filter((line) => line['msg'] === msg);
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

async function assertAccepted(path: string, payload: object): Promise<void> {
  const response = await post(path, payload);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), payload);
}

test("forwards each route to llama-server's path, without the query, with llama-server's key", async () => {
  await post('/v1/messages?beta=true', messagesRequest);
  await post('/v1/messages/count_tokens?beta=true', countTokensRequest);
  assert.deepEqual(
    llama.requests.map((request) => [request.url, request.headers.authorization]),
    [
      ['/v1/messages', 'Bearer llama-key'],
      ['/v1/messages/count_tokens', 'Bearer llama-key'],
    ],
  );
});

test("forwards a Messages request shaped like Claude Code's with only its system message changed, to a user one", async () => {
  const response = await post('/v1/messages?beta=true', messagesRequest);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), {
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
    response.json(),
    withMessage(countTokensRequest, {
      role: 'user',
      content: '<system-reminder>\nHi\n</system-reminder>',
    }),
  );
});

test('forwards system messages unchanged when the rewrite is off', async () => {
  await app.close();
  app = buildRoutesApp(false);
  await assertAccepted('/v1/messages?beta=true', messagesRequest);
  await assertAccepted(
    '/v1/messages/count_tokens',
    withMessage(countTokensRequest, { role: 'system', content: 'Hi' }),
  );
});

test("forwards count_tokens requests shaped like Claude Code's unchanged", async () => {
  await assertAccepted('/v1/messages/count_tokens?beta=true', countTokensRequest);
  await assertAccepted('/v1/messages/count_tokens?beta=true', countToolsRequest);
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
  assert.equal(llama.requests.length, 0);
});

test("accepts headers in any case, converts the retry count, and ignores headers it doesn't read", async () => {
  for (const [url, payload] of [
    ['/v1/messages', minimalRequest],
    ['/v1/messages/count_tokens', countTokensRequest],
  ] as const) {
    const response = await app.inject({
      method: 'POST',
      url,
      headers: {
        ...auth,
        'Anthropic-Version': '2023-06-01',
        'x-stainless-retry-count': '0',
        'x-stainless-os': 'Linux',
        'x-app': 'cli',
      },
      payload,
    });
    assert.equal(response.statusCode, 200, `${url} ${response.body}`);
  }
});

test("logs Claude Code's identifying headers at debug, including for a refused token, without credentials", async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/messages',
    headers: {
      authorization: 'Bearer wrong-token',
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'claude-code-20250219',
      'user-agent': 'claude-cli/2.1.316 (external, cli)',
      'x-claude-code-session-id': 'session-1',
      'x-claude-code-prompt-id': 'prompt-1',
      'x-claude-code-request-class': 'main',
      'x-stainless-retry-count': '0',
    },
    payload: minimalRequest,
  });
  assert.equal(response.statusCode, 401);
  const lines = loggedWith('client request');
  assert.equal(lines.length, 1);
  const { level, sessionId, promptId, requestClass, retryCount } = lines[0] ?? {};
  // pino's numbers: 20 is debug.
  assert.deepEqual(
    { level, sessionId, promptId, requestClass, retryCount },
    {
      level: 20,
      sessionId: 'session-1',
      promptId: 'prompt-1',
      requestClass: 'main',
      retryCount: '0',
    },
  );
  assert.equal(lines[0]?.['userAgent'], 'claude-cli/2.1.316 (external, cli)');
  assert.equal(lines[0]?.['anthropicBeta'], 'claude-code-20250219');
  assert.equal(lines[0]?.['hasAuthorization'], true);
  assert.equal(lines[0]?.['hasXApiKey'], false);
  assert.doesNotMatch(JSON.stringify(logLines), /wrong-token/);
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

  const messages = await post('/v1/messages', messagesRequest);
  const countTokens = await post(
    '/v1/messages/count_tokens',
    withMessage(countTokensRequest, { role: 'system', content: 'Hi' }),
  );
  // llama-server echoes what it received.
  const lines = loggedWith('upstream request body');
  assert.deepEqual(
    lines.map((line) => [line['rewrittenMessages'], line['upstreamRequestBody']]),
    [
      [1, messages.json()],
      [1, countTokens.json()],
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
  const sentBodies = llama.requests.map((request) => request.body);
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

test('counts no rewritten messages when the rewrite is off', async () => {
  await app.close();
  app = buildRoutesApp(false);
  await post('/v1/messages', messagesRequest);
  assert.deepEqual(
    loggedWith('upstream request').map((line) => line['rewrittenMessages']),
    [0],
  );
  assert.deepEqual(loggedWith('upstream request body'), []);
});
