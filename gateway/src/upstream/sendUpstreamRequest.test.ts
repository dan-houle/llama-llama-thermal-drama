import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { createServer, request, type ClientRequest, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import Fastify, { type FastifyInstance } from 'fastify';
import { LlamaServer } from './LlamaServer.mock.ts';
import { sendUpstreamRequest } from './sendUpstreamRequest.ts';
import type { UpstreamRequestOptions } from './types/UpstreamRequestOptions.ts';

const llama = new LlamaServer();
let app: FastifyInstance;
let appPort: number;
// Where /unreachable forwards: a port nothing listens on.
let closedPort: number;
// What the app logs at info and above, parsed, with each level as its name.
const logLines: Record<string, unknown>[] = [];

before(async () => {
  await llama.start();
  const closed = createServer().listen(0, '127.0.0.1');
  await once(closed, 'listening');
  closedPort = (closed.address() as AddressInfo).port;
  closed.close();

  app = Fastify({
    logger: {
      level: 'info',
      formatters: { level: (label) => ({ level: label }) },
      stream: { write: (line: string) => logLines.push(JSON.parse(line)) },
    },
  });
  app.post('/forward', (_request, reply) => sendUpstreamRequest(reply, optionsFor(llama.port)));
  app.post('/unreachable', (_request, reply) => sendUpstreamRequest(reply, optionsFor(closedPort)));
  await app.listen({ port: 0, host: '127.0.0.1' });
  appPort = (app.server.address() as AddressInfo).port;
});

after(async () => {
  await app.close();
  await llama.stop();
});

beforeEach(() => {
  llama.mode = 'echo';
  llama.requests.length = 0;
  logLines.length = 0;
});

const upstreamBody = '{"model":"qwen3.6","max_tokens":1}';

// A request as buildUpstreamRequestOptions builds one.
function optionsFor(port: number): UpstreamRequestOptions {
  return {
    host: '127.0.0.1',
    port,
    method: 'POST',
    path: '/v1/messages',
    headers: {
      authorization: 'Bearer llama-key',
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(upstreamBody)),
    },
    body: upstreamBody,
  };
}

// A request from a client that can leave at any point.
function startRequest(): ClientRequest {
  const clientRequest = request({
    port: appPort,
    method: 'POST',
    path: '/forward',
    headers: { 'content-type': 'application/json' },
  });
  clientRequest.on('error', () => {});
  clientRequest.end('{"model":"qwen3.6"}');
  return clientRequest;
}

function loggedWith(msg: string): Record<string, unknown> | undefined {
  return logLines.find((line) => line['msg'] === msg);
}

// The summary is logged when llama-server's response closes, which can be just after the client
// has its answer.
async function loggedEventually(msg: string): Promise<Record<string, unknown> | undefined> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const line = loggedWith(msg);
    if (line !== undefined) return line;
    await setTimeout(10);
  }
  return undefined;
}

test("returns llama-server's response with only its content-type header, and logs it as completed with its status and times", async () => {
  const response = await app.inject({ method: 'POST', url: '/forward', payload: {} });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['content-type'], 'application/json');
  // llama-server sent one, which would let any web page read the response.
  assert.equal(response.headers['access-control-allow-origin'], undefined);
  assert.equal(response.body, upstreamBody);

  const completed = await loggedEventually('upstream request completed');
  assert.equal(completed?.['upstreamStatus'], 200);
  assert.equal(completed?.['level'], 'info');
  const firstByte = completed?.['upstreamFirstByteTime'];
  const total = completed?.['upstreamResponseTime'];
  assert.equal(typeof firstByte, 'number');
  assert.equal(typeof total, 'number');
  assert.ok((firstByte as number) <= (total as number));
});

test("passes llama-server's error status and body through, and logs only the status", async () => {
  llama.mode = 'fail';
  const response = await app.inject({ method: 'POST', url: '/forward', payload: {} });
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.json(), { error: { message: 'llama failed' } });

  const completed = await loggedEventually('upstream request completed');
  assert.equal(completed?.['upstreamStatus'], 500);
  assert.equal(completed?.['level'], 'warn');
  assert.doesNotMatch(JSON.stringify(logLines), /llama failed/);
});

test("answers 502 when llama-server refuses the gateway's key, without its body", async () => {
  for (const [mode, status] of [
    ['unauthorized', 401],
    ['forbidden', 403],
  ] as const) {
    llama.mode = mode;
    logLines.length = 0;
    const response = await app.inject({ method: 'POST', url: '/forward', payload: {} });
    assert.equal(response.statusCode, 502, mode);
    assert.equal(response.json().message, `upstream refused the gateway's key with ${status}`);
    assert.doesNotMatch(response.body, /Invalid API Key/);
    const completed = loggedWith('upstream request completed');
    assert.equal(completed?.['upstreamStatus'], status);
    assert.equal(completed?.['level'], 'warn');
  }
});

test("answers 502 when llama-server can't be reached, and logs the upstream request as errored", async () => {
  const response = await app.inject({ method: 'POST', url: '/unreachable', payload: {} });
  assert.equal(response.statusCode, 502);
  assert.match(response.json().message, /ECONNREFUSED/);

  const errored = loggedWith('upstream request errored');
  assert.equal(typeof errored?.['upstreamResponseTime'], 'number');
  assert.equal(errored?.['upstreamStatus'], undefined);
  assert.equal(errored?.['level'], 'warn');
});

test(
  "streams the response as it arrives, and drops llama-server's request when the client leaves",
  { timeout: 5000 },
  async () => {
    llama.mode = 'hold';
    const clientRequest = startRequest();
    const [response] = (await once(clientRequest, 'response')) as [IncomingMessage];
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['content-type'], 'text/event-stream');
    // The first event arrives while llama-server's response is still open.
    const [chunk] = (await once(response, 'data')) as [Buffer];
    assert.equal(chunk.toString(), 'event: message_start\ndata: {}\n\n');

    const closedEarly = once(llama.events, 'closedEarly');
    clientRequest.destroy();
    await closedEarly;

    const aborted = await loggedEventually('upstream request aborted');
    assert.equal(aborted?.['upstreamStatus'], 200);
    assert.equal(aborted?.['level'], 'info');
    assert.equal(typeof aborted?.['upstreamFirstByteTime'], 'number');
  },
);

test(
  "drops llama-server's request when the client leaves after its headers but before its first byte, without logging an error",
  { timeout: 5000 },
  async () => {
    llama.mode = 'headersOnly';
    const received = once(llama.events, 'request');
    const clientRequest = startRequest();
    await received;
    // Time for llama-server's headers to reach the gateway.
    await setTimeout(50);

    const closedEarly = once(llama.events, 'closedEarly');
    clientRequest.destroy();
    await closedEarly;

    const aborted = await loggedEventually('upstream request aborted');
    assert.equal(typeof aborted?.['upstreamResponseTime'], 'number');
    assert.equal(aborted?.['upstreamStatus'], undefined);
    assert.equal(aborted?.['level'], 'info');
    // Time for Fastify to log an error, if it were going to.
    await setTimeout(50);
    const problems = logLines.filter(
      (line) => line['level'] === 'warn' || line['level'] === 'error',
    );
    assert.deepEqual(problems, []);
  },
);

test(
  'logs the upstream request as errored when llama-server drops the connection mid-response',
  { timeout: 5000 },
  async () => {
    llama.mode = 'drop';
    startRequest();

    const errored = await loggedEventually('upstream request errored');
    assert.equal(errored?.['upstreamStatus'], 200);
    assert.equal(errored?.['level'], 'warn');
  },
);
