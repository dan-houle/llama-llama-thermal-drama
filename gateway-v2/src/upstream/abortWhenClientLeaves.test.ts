import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import { abortWhenClientLeaves } from './abortWhenClientLeaves.ts';

// Stands in for a response: a stream that accepts whatever is written.
function response(): Writable {
  return new Writable({ write: (_chunk, _encoding, callback) => callback() });
}

test('aborts when the response closes before it has finished, as when the client leaves', async () => {
  const stream = response();
  const signal = abortWhenClientLeaves(stream);
  const closed = once(stream, 'close');
  stream.destroy();
  await closed;
  assert.equal(signal.aborted, true);
});

test("doesn't abort when the response finishes", async () => {
  const stream = response();
  const signal = abortWhenClientLeaves(stream);
  const closed = once(stream, 'close');
  stream.end('done');
  await closed;
  assert.equal(signal.aborted, false);
});
