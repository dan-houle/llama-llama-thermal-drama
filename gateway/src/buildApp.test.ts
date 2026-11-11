import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { countTokensRequest, messagesRequest } from './anthropic/anthropicRequests.mock.ts';
import { buildApp } from './buildApp.ts';
import { defaults } from './config/defaults.ts';
import { LlamaServer } from './upstream/LlamaServer.mock.ts';

// The whole app, in front of a stand-in llama-server that answers 200 to anything forwarded, with
// a CORS header.
const llama = new LlamaServer();
let app: FastifyInstance;
let appPort: number;

before(async () => {
  await llama.start();
  app = buildApp({ ...defaults, UPSTREAM_PORT: llama.port, UPSTREAM_API_KEY: 'llama-key' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  appPort = (app.server.address() as AddressInfo).port;
});

after(async () => {
  await app.close();
  await llama.stop();
});

const auth = { authorization: `Bearer ${defaults.GATEWAY_CLIENT_TOKEN}` };
const version = { 'anthropic-version': '2023-06-01' };
const messagesUrl = '/anthropic/v1/messages';
const countTokensUrl = '/anthropic/v1/messages/count_tokens';

// Polls the log, since an upstream request's outcome is logged when its response closes, which can
// be just after the client has its answer.
async function loggedEventually(
  lines: Record<string, unknown>[],
  msg: string,
): Promise<Record<string, unknown> | undefined> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const line = lines.find((logged) => logged['msg'] === msg);
    if (line !== undefined) return line;
    await setTimeout(10);
  }
  return undefined;
}

test('answers 413 to a body over GATEWAY_MAX_BODY_MB', async (t) => {
  const smallApp = buildApp({
    ...defaults,
    GATEWAY_MAX_BODY_MB: 1,
    UPSTREAM_PORT: llama.port,
    UPSTREAM_API_KEY: 'llama-key',
  });
  t.after(() => smallApp.close());
  const response = await smallApp.inject({
    method: 'POST',
    url: messagesUrl,
    headers: { ...auth, ...version, 'content-type': 'application/json' },
    payload: JSON.stringify({ text: 'x'.repeat(1024 * 1024) }),
  });
  assert.equal(response.statusCode, 413);
});

test('checks the host and path before the token, answering both alike', async () => {
  const cases: [string, string][] = [
    ['evil.example', messagesUrl],
    ['localhost', '/slots'],
  ];
  for (const [host, url] of cases) {
    const response = await app.inject({ method: 'POST', url, headers: { host }, payload: {} });
    assert.deepEqual(
      response.json(),
      { message: `Route POST:${url} not found`, error: 'Not Found', statusCode: 404 },
      `${host} ${url}`,
    );
  }
});

// A web page can send these cross-origin without a preflight: a POST with no headers of its own
// and one of three content types.
test('forwards no request a web page can send without a preflight', async () => {
  const forwarded = llama.requests.length;
  const body = JSON.stringify(countTokensRequest);
  for (const contentType of [
    'text/plain',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=x',
  ]) {
    const response = await app.inject({
      method: 'POST',
      url: messagesUrl,
      headers: { 'content-type': contentType },
      payload: body,
    });
    assert.equal(response.statusCode, 401, contentType);
  }
  assert.equal(llama.requests.length, forwarded);
});

test('answers a preflight 404, without CORS headers', async () => {
  const response = await app.inject({
    method: 'OPTIONS',
    url: messagesUrl,
    headers: {
      origin: 'https://evil.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,anthropic-version,content-type',
    },
  });
  assert.equal(response.statusCode, 404);
  assert.deepEqual(corsHeaderNames(response.headers), []);
});

test('passes no CORS header from llama-server back to the client', async () => {
  const response = await app.inject({
    method: 'POST',
    url: countTokensUrl,
    headers: { ...auth, ...version },
    payload: countTokensRequest,
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(corsHeaderNames(response.headers), []);
});

test(
  "refuses a missing token, or a body that isn't JSON, before the body arrives",
  { timeout: 5000 },
  async () => {
    assert.equal(await statusBeforeBody({ 'content-type': 'application/json' }), 401);
    assert.equal(await statusBeforeBody({ ...auth, 'content-type': 'text/plain' }), 415);
  },
);

test('logs allowed headers at debug, even for a refused host or token, without credentials', async (t) => {
  const lines: Record<string, unknown>[] = [];
  const debugApp = buildApp(
    { ...defaults, UPSTREAM_PORT: llama.port, UPSTREAM_API_KEY: 'llama-key' },
    {
      logger: { level: 'debug', stream: { write: (line: string) => lines.push(JSON.parse(line)) } },
    },
  );
  t.after(() => debugApp.close());
  const claudeCodeHeaders = {
    'anthropic-beta': 'claude-code-20250219',
    'user-agent': 'claude-cli/2.1.316 (external, cli)',
    'x-claude-code-session-id': 'session-1',
    'x-claude-code-prompt-id': 'prompt-1',
    'x-claude-code-request-class': 'main',
    'x-stainless-retry-count': '0',
  };

  const wrongToken = await debugApp.inject({
    method: 'POST',
    url: messagesUrl,
    headers: { ...version, ...claudeCodeHeaders, authorization: 'Bearer wrong-token' },
    payload: {},
  });
  const unknownHost = await debugApp.inject({
    method: 'POST',
    url: messagesUrl,
    headers: { host: 'evil.example', 'x-api-key': 'wrong-key' },
    payload: {},
  });
  assert.deepEqual([wrongToken.statusCode, unknownHost.statusCode], [401, 404]);

  // pino's numbers: 20 is debug. light-my-request sends its own user-agent.
  const logged = lines
    .filter((line) => line['msg'] === 'client request')
    .map(({ level, clientRequestHeaders, hasAuthorization, hasXApiKey }) => ({
      level,
      clientRequestHeaders,
      hasAuthorization,
      hasXApiKey,
    }));
  assert.deepEqual(logged, [
    {
      level: 20,
      clientRequestHeaders: claudeCodeHeaders,
      hasAuthorization: true,
      hasXApiKey: false,
    },
    {
      level: 20,
      clientRequestHeaders: { 'user-agent': 'lightMyRequest' },
      hasAuthorization: false,
      hasXApiKey: true,
    },
  ]);
  assert.doesNotMatch(JSON.stringify(lines), /wrong-token|wrong-key/);
});

test("never logs llama-server's key, even at trace", async (t) => {
  const key = 'llama-key-never-logged';
  const lines: string[] = [];
  const tracedApp = buildApp(
    { ...defaults, UPSTREAM_PORT: llama.port, UPSTREAM_API_KEY: key },
    { logger: { level: 'trace', stream: { write: (line: string) => lines.push(line) } } },
  );
  t.after(async () => {
    llama.mode = 'echo';
    await tracedApp.close();
  });
  const headers = { ...auth, ...version };

  // A rewritten body, logged whole at trace; count_tokens; the key sent as the client's token; and
  // llama-server refusing the key.
  await tracedApp.inject({ method: 'POST', url: messagesUrl, headers, payload: messagesRequest });
  assert.equal(llama.requests.at(-1)?.headers.authorization, `Bearer ${key}`);
  await tracedApp.inject({
    method: 'POST',
    url: countTokensUrl,
    headers,
    payload: countTokensRequest,
  });
  await tracedApp.inject({
    method: 'POST',
    url: messagesUrl,
    headers: { ...headers, authorization: `Bearer ${key}` },
    payload: messagesRequest,
  });
  llama.mode = 'unauthorized';
  const refused = await tracedApp.inject({
    method: 'POST',
    url: messagesUrl,
    headers,
    payload: messagesRequest,
  });
  assert.equal(refused.statusCode, 502);

  assert.ok(lines.some((line) => line.includes('"upstream request body"')));
  assert.equal(lines.filter((line) => line.includes(key)).length, 0);
});

test('closing ends an open response, which logs as aborted', { timeout: 5000 }, async (t) => {
  const lines: Record<string, unknown>[] = [];
  const closingApp = buildApp(
    { ...defaults, UPSTREAM_PORT: llama.port, UPSTREAM_API_KEY: 'llama-key' },
    {
      logger: { level: 'info', stream: { write: (line: string) => lines.push(JSON.parse(line)) } },
    },
  );
  await closingApp.listen({ port: 0, host: '127.0.0.1' });
  llama.mode = 'hold';
  t.after(() => {
    llama.mode = 'echo';
  });

  const clientRequest = request({
    port: (closingApp.server.address() as AddressInfo).port,
    method: 'POST',
    path: countTokensUrl,
    headers: { ...auth, ...version, 'content-type': 'application/json' },
  });
  clientRequest.on('error', () => {});
  clientRequest.end(JSON.stringify(countTokensRequest));
  const [response] = (await once(clientRequest, 'response')) as [IncomingMessage];
  response.on('error', () => {});
  assert.equal(response.statusCode, 200);

  const closedEarly = once(llama.events, 'closedEarly');
  await closingApp.close();
  await closedEarly;
  assert.ok(await loggedEventually(lines, 'upstream request aborted'));
});

function corsHeaderNames(headers: Record<string, unknown>): string[] {
  return Object.keys(headers).filter((name) => name.startsWith('access-control-'));
}

// Sends the headers of a large body, then none of it.
async function statusBeforeBody(headers: Record<string, string>): Promise<number | undefined> {
  const clientRequest = request({
    port: appPort,
    method: 'POST',
    path: messagesUrl,
    headers: {
      ...headers,
      ...version,
      'content-length': String(1024 * 1024),
    },
  });
  clientRequest.on('error', () => {});
  clientRequest.flushHeaders();
  const [response] = (await once(clientRequest, 'response')) as [IncomingMessage];
  clientRequest.destroy();
  return response.statusCode;
}
