import { beforeEach, mock, test, type Mock } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { RequestOptions } from 'node:http';
import { setImmediate } from 'node:timers/promises';
import type { UpstreamRequestOptions } from '../core/upstream/types/UpstreamRequestOptions.ts';

// node:http's request returns this, and each test sends its events.
type FakeClientRequest = EventEmitter & { end: Mock<(body: string) => void> };

let outgoing = fakeClientRequest();
const request = mock.fn<(options: RequestOptions) => FakeClientRequest>(() => outgoing);
mock.module('node:http', { exports: { request } });
// Imported after the mock, so it gets the fake request.
const { requestUpstream } = await import('./requestUpstream.ts');

beforeEach(() => {
  outgoing = fakeClientRequest();
  request.mock.resetCalls();
});

function fakeClientRequest(): FakeClientRequest {
  return Object.assign(new EventEmitter(), { end: mock.fn<(body: string) => void>() });
}

const options: UpstreamRequestOptions = {
  host: '127.0.0.1',
  port: 5262,
  method: 'POST',
  path: '/v1/messages',
  headers: { authorization: 'Bearer llama-key', 'content-type': 'application/json' },
  body: '{"model":"qwen3.6"}',
};

// Fails a test whose promise never settles, which would otherwise hang the run.
const failIfStuck = { timeout: 1000 };

test(
  'sends the request with the signal, and resolves with the response once its first bytes arrive',
  failIfStuck,
  async () => {
    const { signal } = new AbortController();
    let resolved = false;
    const pending = requestUpstream(options, signal).then((response) => {
      resolved = true;
      return response;
    });

    const { host, port, method, path, headers, body } = options;
    assert.equal(request.mock.callCount(), 1);
    const sent = request.mock.calls[0]?.arguments[0];
    assert.deepEqual(sent, { host, port, method, path, headers, signal });
    // The same signal, which deepEqual can't tell from another that hasn't aborted.
    assert.equal(sent?.signal, signal);
    assert.deepEqual(
      outgoing.end.mock.calls.map((call) => call.arguments),
      [[body]],
    );

    const response = new EventEmitter();
    outgoing.emit('response', response);
    // Everything queued runs first, so a promise that resolved on the headers would have by now.
    await setImmediate();
    assert.equal(resolved, false);
    response.emit('readable');
    assert.equal(await pending, response);
  },
);

test('rejects when the request fails', failIfStuck, async () => {
  const pending = requestUpstream(options, new AbortController().signal);
  const error = new Error('connect ECONNREFUSED 127.0.0.1:5262');
  outgoing.emit('error', error);
  await assert.rejects(pending, error);
});

test('rejects when the signal aborts before the response', failIfStuck, async () => {
  const abortController = new AbortController();
  const pending = requestUpstream(options, abortController.signal);
  abortController.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});

test(
  "rejects when the signal aborts after the response's headers, before its first bytes",
  failIfStuck,
  async () => {
    const abortController = new AbortController();
    const pending = requestUpstream(options, abortController.signal);
    outgoing.emit('response', new EventEmitter());
    await setImmediate();
    abortController.abort();
    await assert.rejects(pending, { name: 'AbortError' });
  },
);
