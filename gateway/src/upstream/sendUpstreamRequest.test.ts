import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { PassThrough } from 'node:stream';
import { pino } from 'pino';
import type { UpstreamRequestOptions } from '../core/upstream/types/UpstreamRequestOptions.ts';

// Each test sets what requestUpstream does, and aborts clientLeft when the client leaves.
const requestUpstream =
  mock.fn<(options: UpstreamRequestOptions, signal: AbortSignal) => Promise<IncomingMessage>>();
let clientLeft = new AbortController();
mock.module('./requestUpstream.ts', { exports: { requestUpstream } });
// Imported after the mock, so it gets it.
const { sendUpstreamRequest } = await import('./sendUpstreamRequest.ts');

const options: UpstreamRequestOptions = {
  host: '127.0.0.1',
  port: 5262,
  method: 'POST',
  path: '/v1/messages',
  headers: { authorization: 'Bearer llama-key', 'content-type': 'application/json' },
  body: '{"model":"qwen3.6"}',
};

// What sendUpstreamRequest logs at info and above, parsed, with each level as its name.
const logLines: Record<string, unknown>[] = [];
const logger = pino(
  { level: 'info', formatters: { level: (label) => ({ level: label }) } },
  { write: (line: string) => logLines.push(JSON.parse(line)) },
);

function send(): ReturnType<typeof sendUpstreamRequest> {
  return sendUpstreamRequest({ logger, clientLeftSignal: clientLeft.signal, options });
}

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

// Resolves on close alone: once() would reject on the error a destroyed stream emits first.
function closed(upstream: FakeUpstreamResponse): Promise<unknown> {
  return new Promise((resolve) => upstream.once('close', resolve));
}

function loggedWith(msg: string): Record<string, unknown> | undefined {
  return logLines.find((line) => line['msg'] === msg);
}

function warningsAndErrors(): Record<string, unknown>[] {
  return logLines.filter((line) => line['level'] === 'warn' || line['level'] === 'error');
}

test("sends the request with the client's signal, gives llama-server's answer, and logs it as completed", async () => {
  const upstream = completeUpstreamResponse(
    200,
    { 'content-type': 'application/json' },
    '{"id":"msg_1"}',
  );
  respondWith(upstream);
  // The outcome is logged when llama-server's response closes, which can be after the client has
  // its answer.
  const upstreamClosed = once(upstream, 'close');

  const result = await send();
  assert.equal(requestUpstream.mock.callCount(), 1);
  const call = requestUpstream.mock.calls[0];
  assert.deepEqual(call?.arguments[0], options);
  // The same signal, which deepEqual can't tell from another that hasn't aborted.
  assert.equal(call?.arguments[1], clientLeft.signal);
  assert.deepEqual(result, {
    result: 'answered',
    status: 200,
    contentType: 'application/json',
    body: upstream,
  });

  upstream.resume();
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

test("gives llama-server's error status as an answer, and logs only the status", async () => {
  const upstream = completeUpstreamResponse(
    500,
    { 'content-type': 'application/json' },
    '{"error":{"message":"llama failed"}}',
  );
  respondWith(upstream);
  const upstreamClosed = once(upstream, 'close');

  const result = await send();
  assert.equal(result.result, 'answered');
  assert.equal(result.result === 'answered' && result.status, 500);

  upstream.resume();
  await upstreamClosed;
  const completed = loggedWith('upstream request completed');
  assert.equal(completed?.['upstreamStatus'], 500);
  assert.equal(completed?.['level'], 'warn');
  assert.doesNotMatch(JSON.stringify(logLines), /llama failed/);
});

test("says llama-server refused the gateway's request, and drops its body", async () => {
  for (const status of [401, 403]) {
    logLines.length = 0;
    const upstream = completeUpstreamResponse(
      status,
      { 'content-type': 'application/json' },
      '{"error":{"message":"Invalid API Key"}}',
    );
    respondWith(upstream);

    assert.deepEqual(await send(), { result: 'refused', status });
    assert.equal(upstream.destroyed, true);
    const completed = loggedWith('upstream request completed');
    assert.equal(completed?.['upstreamStatus'], status);
    assert.equal(completed?.['level'], 'warn');
  }
});

test('says the request failed, with its error, and logs it as errored', async () => {
  const error = new Error('connect ECONNREFUSED 127.0.0.1:5262');
  requestUpstream.mock.mockImplementation(async () => {
    throw error;
  });

  assert.deepEqual(await send(), {
    result: 'failed',
    message: 'connect ECONNREFUSED 127.0.0.1:5262',
    error,
  });
  const errored = loggedWith('upstream request errored');
  assert.equal(typeof errored?.['upstreamResponseTime'], 'number');
  assert.equal(errored?.['upstreamStatus'], undefined);
  assert.equal(errored?.['level'], 'warn');
});

test('says the request was aborted when the client leaves before llama-server answers', async () => {
  requestUpstream.mock.mockImplementation(async (_options, signal) => {
    throw signal.reason;
  });
  clientLeft.abort();

  assert.deepEqual(await send(), { result: 'aborted' });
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

  await send();
  const upstreamClosed = closed(upstream);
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

  await send();
  const upstreamClosed = closed(upstream);
  upstream.destroy();
  await upstreamClosed;
  const errored = loggedWith('upstream request errored');
  assert.equal(errored?.['upstreamStatus'], 200);
  assert.equal(errored?.['level'], 'warn');
});
