import { beforeEach, mock, test, type Mock } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { PassThrough } from 'node:stream';
import { inspect } from 'node:util';
import type { Logger } from 'ltd-logger/types/Logger';
import type { UpstreamRequestOptions } from '../core/upstream/types/UpstreamRequestOptions.ts';
import { buildLoggerMock } from '../log/Logger.mock.ts';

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

let logger = buildLoggerMock();

function send(): ReturnType<typeof sendUpstreamRequest> {
  return sendUpstreamRequest({
    logger,
    reqId: 'request-1',
    clientLeftSignal: clientLeft.signal,
    options,
  });
}

beforeEach(() => {
  requestUpstream.mock.resetCalls();
  clientLeft = new AbortController();
  logger = buildLoggerMock();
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

// Each call at a level, with its timings, which vary, replaced by their types.
function loggedCalls(level: Mock<Logger['info']>): [Record<string, unknown>, string][] {
  return level.mock.calls.map(({ arguments: [fields, message] }) => [
    {
      ...fields,
      upstreamFirstByteTime: typeof fields['upstreamFirstByteTime'],
      upstreamResponseTime: typeof fields['upstreamResponseTime'],
    },
    message,
  ]);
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
  assert.deepEqual(loggedCalls(logger.info), [
    [
      {
        reqId: 'request-1',
        upstreamStatus: 200,
        upstreamFirstByteTime: 'number',
        upstreamResponseTime: 'number',
      },
      'upstream request completed',
    ],
  ]);
  const [fields] = logger.info.mock.calls[0]?.arguments ?? [];
  assert.ok(Number(fields?.['upstreamFirstByteTime']) <= Number(fields?.['upstreamResponseTime']));
  assert.equal(logger.warn.mock.callCount(), 0);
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
  assert.deepEqual(loggedCalls(logger.warn), [
    [
      {
        reqId: 'request-1',
        upstreamStatus: 500,
        upstreamFirstByteTime: 'number',
        upstreamResponseTime: 'number',
      },
      'upstream request completed',
    ],
  ]);
  assert.equal(logger.info.mock.callCount(), 0);
  const levels = [logger.trace, logger.debug, logger.info, logger.warn, logger.error, logger.fatal];
  const everyCall = levels.flatMap((level) => level.mock.calls.map((call) => call.arguments));
  const logged = inspect(everyCall, {
    depth: Infinity,
    maxStringLength: Infinity,
    maxArrayLength: Infinity,
  });
  assert.doesNotMatch(logged, /llama failed/);
});

test("says llama-server refused the gateway's request, and drops its body", async () => {
  for (const status of [401, 403]) {
    logger = buildLoggerMock();
    const upstream = completeUpstreamResponse(
      status,
      { 'content-type': 'application/json' },
      '{"error":{"message":"Invalid API Key"}}',
    );
    respondWith(upstream);

    assert.deepEqual(await send(), { result: 'refused', status });
    assert.equal(upstream.destroyed, true);
    assert.deepEqual(loggedCalls(logger.warn), [
      [
        {
          reqId: 'request-1',
          upstreamStatus: status,
          upstreamFirstByteTime: 'number',
          upstreamResponseTime: 'number',
        },
        'upstream request completed',
      ],
    ]);
  }
});

test('says the request failed, with its error, and logs the failure', async () => {
  const error = new Error('connect ECONNREFUSED 127.0.0.1:5262');
  requestUpstream.mock.mockImplementation(async () => {
    throw error;
  });

  assert.deepEqual(await send(), { result: 'failed', error });
  assert.deepEqual(loggedCalls(logger.warn), [
    [
      {
        reqId: 'request-1',
        upstreamStatus: undefined,
        upstreamFirstByteTime: 'undefined',
        upstreamResponseTime: 'number',
      },
      'upstream request failed',
    ],
  ]);
});

test('says the request was aborted when the client leaves before llama-server answers', async () => {
  requestUpstream.mock.mockImplementation(async (_options, signal) => {
    throw signal.reason;
  });
  clientLeft.abort();

  assert.deepEqual(await send(), { result: 'aborted' });
  assert.deepEqual(loggedCalls(logger.info), [
    [
      {
        reqId: 'request-1',
        upstreamStatus: undefined,
        upstreamFirstByteTime: 'undefined',
        upstreamResponseTime: 'number',
      },
      'upstream request aborted',
    ],
  ]);
  assert.equal(logger.warn.mock.callCount(), 0);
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
  assert.deepEqual(loggedCalls(logger.info), [
    [
      {
        reqId: 'request-1',
        upstreamStatus: 200,
        upstreamFirstByteTime: 'number',
        upstreamResponseTime: 'number',
      },
      'upstream request aborted',
    ],
  ]);
  assert.equal(logger.warn.mock.callCount(), 0);
});

test('logs the request as failed when llama-server cuts the response off', async () => {
  const upstream = fakeUpstreamResponse(200, { 'content-type': 'text/event-stream' });
  upstream.write('event: message_start\ndata: {}\n\n');
  respondWith(upstream);

  await send();
  const upstreamClosed = closed(upstream);
  upstream.destroy();
  await upstreamClosed;
  assert.deepEqual(loggedCalls(logger.warn), [
    [
      {
        reqId: 'request-1',
        upstreamStatus: 200,
        upstreamFirstByteTime: 'number',
        upstreamResponseTime: 'number',
      },
      'upstream request failed',
    ],
  ]);
});
