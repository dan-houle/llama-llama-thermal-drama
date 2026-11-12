import { after, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import Fastify from 'fastify';
import type { UpstreamRequestOptions } from './types/UpstreamRequestOptions.ts';

// Each test sets what requestUpstream does, and aborts clientLeft when the client leaves.
const requestUpstream =
  mock.fn<(options: UpstreamRequestOptions, signal: AbortSignal) => Promise<IncomingMessage>>();
let clientLeft = new AbortController();
const abortWhenClientLeaves = mock.fn<(response: ServerResponse) => AbortSignal>(
  () => clientLeft.signal,
);
mock.module('./requestUpstream.ts', { exports: { requestUpstream } });
mock.module('./abortWhenClientLeaves.ts', { exports: { abortWhenClientLeaves } });
// Imported after the mocks, so it gets them.
const { sendUpstreamRequest } = await import('./sendUpstreamRequest.ts');

const options: UpstreamRequestOptions = {
  host: '127.0.0.1',
  port: 9931,
  method: 'POST',
  path: '/v1/messages',
  headers: { authorization: 'Bearer llama-key', 'content-type': 'application/json' },
  body: '{"model":"qwen3.6"}',
};

// What the app logs at info and above, parsed, with each level as its name.
const logLines: Record<string, unknown>[] = [];
const app = Fastify({
  logger: {
    level: 'info',
    formatters: { level: (label) => ({ level: label }) },
    stream: { write: (line: string) => logLines.push(JSON.parse(line)) },
  },
});
app.post('/forward', (_request, reply) => sendUpstreamRequest(reply, options));
after(() => app.close());

beforeEach(() => {
  requestUpstream.mock.resetCalls();
  clientLeft = new AbortController();
  logLines.length = 0;
});

// llama-server's response: a stream with the fields sendUpstreamRequest reads.
type FakeUpstreamResponse = PassThrough & {
  statusCode: number;
  headers: IncomingHttpHeaders;
  complete: boolean;
};

function fakeUpstreamResponse(
  statusCode: number,
  headers: IncomingHttpHeaders,
): FakeUpstreamResponse {
  return Object.assign(new PassThrough(), { statusCode, headers, complete: false });
}

// A response llama-server has sent in full.
function completeUpstreamResponse(
  statusCode: number,
  headers: IncomingHttpHeaders,
  body: string,
): FakeUpstreamResponse {
  const upstream = fakeUpstreamResponse(statusCode, headers);
  upstream.complete = true;
  upstream.end(body);
  return upstream;
}

function respondWith(upstream: FakeUpstreamResponse): void {
  requestUpstream.mock.mockImplementation(async () => upstream as unknown as IncomingMessage);
}

function loggedWith(msg: string): Record<string, unknown> | undefined {
  return logLines.find((line) => line['msg'] === msg);
}

function warningsAndErrors(): Record<string, unknown>[] {
  return logLines.filter((line) => line['level'] === 'warn' || line['level'] === 'error');
}

test("sends the request with the client's signal, returns the response with only its content-type header, and logs it as completed", async () => {
  const upstream = completeUpstreamResponse(
    200,
    {
      'content-type': 'application/json',
      // Would let any web page read the response.
      'access-control-allow-origin': '*',
    },
    '{"id":"msg_1"}',
  );
  respondWith(upstream);
  // The outcome is logged when llama-server's response closes, which can be after the client has
  // its answer.
  const upstreamClosed = once(upstream, 'close');

  const response = await app.inject({ method: 'POST', url: '/forward' });
  assert.equal(requestUpstream.mock.callCount(), 1);
  const call = requestUpstream.mock.calls[0];
  assert.deepEqual(call?.arguments[0], options);
  // The same signal, which deepEqual can't tell from another that hasn't aborted.
  assert.equal(call?.arguments[1], clientLeft.signal);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['content-type'], 'application/json');
  assert.equal(response.headers['access-control-allow-origin'], undefined);
  assert.equal(response.body, '{"id":"msg_1"}');

  await upstreamClosed;
  const completed = loggedWith('upstream request completed');
  assert.equal(completed?.['upstreamStatus'], 200);
  assert.equal(completed?.['level'], 'info');
  const firstByte = completed?.['upstreamFirstByteTime'];
  const total = completed?.['upstreamResponseTime'];
  assert.equal(typeof firstByte, 'number');
  assert.equal(typeof total, 'number');
  assert.ok((firstByte as number) <= (total as number));
});

test("passes llama-server's error status and body through, and logs only the status", async () => {
  const upstream = completeUpstreamResponse(
    500,
    { 'content-type': 'application/json' },
    '{"error":{"message":"llama failed"}}',
  );
  respondWith(upstream);
  const upstreamClosed = once(upstream, 'close');

  const response = await app.inject({ method: 'POST', url: '/forward' });
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.json(), { error: { message: 'llama failed' } });

  await upstreamClosed;
  const completed = loggedWith('upstream request completed');
  assert.equal(completed?.['upstreamStatus'], 500);
  assert.equal(completed?.['level'], 'warn');
  assert.doesNotMatch(JSON.stringify(logLines), /llama failed/);
});

test("answers 502 when llama-server refuses the gateway's key, without its body", async () => {
  for (const status of [401, 403]) {
    logLines.length = 0;
    const upstream = completeUpstreamResponse(
      status,
      { 'content-type': 'application/json' },
      '{"error":{"message":"Invalid API Key"}}',
    );
    respondWith(upstream);

    const response = await app.inject({ method: 'POST', url: '/forward' });
    assert.equal(response.statusCode, 502, String(status));
    assert.equal(response.json().message, `upstream refused the gateway's key with ${status}`);
    assert.doesNotMatch(response.body, /Invalid API Key/);
    assert.equal(upstream.destroyed, true);
    const completed = loggedWith('upstream request completed');
    assert.equal(completed?.['upstreamStatus'], status);
    assert.equal(completed?.['level'], 'warn');
  }
});

test('answers 502 when the request fails, and logs it as errored', async () => {
  requestUpstream.mock.mockImplementation(async () => {
    throw new Error('connect ECONNREFUSED 127.0.0.1:9931');
  });

  const response = await app.inject({ method: 'POST', url: '/forward' });
  assert.equal(response.statusCode, 502);
  assert.equal(response.json().message, 'connect ECONNREFUSED 127.0.0.1:9931');
  const errored = loggedWith('upstream request errored');
  assert.equal(typeof errored?.['upstreamResponseTime'], 'number');
  assert.equal(errored?.['upstreamStatus'], undefined);
  assert.equal(errored?.['level'], 'warn');
});

test("logs the request as aborted, and doesn't answer, when the client leaves before llama-server answers", async () => {
  const called = Promise.withResolvers<void>();
  requestUpstream.mock.mockImplementation(async (_options, signal) => {
    called.resolve();
    throw signal.reason;
  });
  clientLeft.abort();

  // The client has left, so nothing answers and inject never resolves.
  void app.inject({ method: 'POST', url: '/forward' });
  await called.promise;
  await setImmediate();
  const aborted = loggedWith('upstream request aborted');
  assert.equal(typeof aborted?.['upstreamResponseTime'], 'number');
  assert.equal(aborted?.['upstreamStatus'], undefined);
  assert.equal(aborted?.['level'], 'info');
  assert.deepEqual(warningsAndErrors(), []);
});

test('logs the request as aborted when the client leaves mid-response', async () => {
  const upstream = fakeUpstreamResponse(200, { 'content-type': 'text/event-stream' });
  upstream.write('event: message_start\ndata: {}\n\n');
  respondWith(upstream);
  // Fastify starts reading llama-server's response once it has the client's.
  const reading = once(upstream, 'resume');
  // inject rejects when the response is cut off.
  app.inject({ method: 'POST', url: '/forward' }).catch(() => {});
  await reading;

  const upstreamClosed = once(upstream, 'close');
  clientLeft.abort();
  upstream.destroy();
  await upstreamClosed;
  const aborted = loggedWith('upstream request aborted');
  assert.equal(aborted?.['upstreamStatus'], 200);
  assert.equal(aborted?.['level'], 'info');
  assert.equal(typeof aborted?.['upstreamFirstByteTime'], 'number');
});

test('logs the request as errored when llama-server cuts the response off', async () => {
  const upstream = fakeUpstreamResponse(200, { 'content-type': 'text/event-stream' });
  upstream.write('event: message_start\ndata: {}\n\n');
  respondWith(upstream);
  const reading = once(upstream, 'resume');
  // inject rejects when the response is cut off.
  app.inject({ method: 'POST', url: '/forward' }).catch(() => {});
  await reading;

  const upstreamClosed = once(upstream, 'close');
  upstream.destroy();
  await upstreamClosed;
  const errored = loggedWith('upstream request errored');
  assert.equal(errored?.['upstreamStatus'], 200);
  assert.equal(errored?.['level'], 'warn');
});
