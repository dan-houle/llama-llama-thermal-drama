import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PassThrough, Writable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { startBodySample } from './startBodySample.ts';
import type { BodySample } from './types/BodySample.ts';

const sampleBytes = 64 * 1024;

// Streams the chunks through startBodySample, discards the body as refuseRequest does, and
// describes it once it has ended.
async function sampleOf(chunks: Buffer[]): Promise<BodySample | undefined> {
  const body = new PassThrough();
  const getBodySample = startBodySample(body);
  body.resume();
  for (const chunk of chunks) {
    body.write(chunk);
  }
  body.end();
  await finished(body);
  return getBodySample();
}

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

test('describes a UTF-8 body as text', async () => {
  const body = Buffer.from('0014command=ls-refs\n0000 é');
  assert.deepEqual(await sampleOf([body]), {
    size: body.length,
    sha256: sha256(body),
    truncated: false,
    text: '0014command=ls-refs\n0000 é',
  });
});

test('describes a body that is not UTF-8 as base64', async () => {
  const body = Buffer.from([0x50, 0x41, 0x43, 0x4b, 0xff, 0xfe, 0x00]);
  assert.deepEqual(await sampleOf([body]), {
    size: body.length,
    sha256: sha256(body),
    truncated: false,
    base64: body.toString('base64'),
  });
});

test('keeps the first 64 KiB of a longer body, with the size and hash of all of it', async () => {
  const first = Buffer.alloc(40 * 1024, 'a');
  const second = Buffer.alloc(40 * 1024, 'b');
  const sample = await sampleOf([first, second]);
  assert.ok(sample);
  assert.equal(sample.size, 80 * 1024);
  assert.equal(sample.sha256, sha256(Buffer.concat([first, second])));
  assert.equal(sample.truncated, true);
  assert.equal(sample.text, 'a'.repeat(40 * 1024) + 'b'.repeat(24 * 1024));
});

test('keeps a body cut partway through a character as text', async () => {
  // 'é' is two bytes, so the last one before the cut is its first byte.
  const body = Buffer.concat([Buffer.alloc(sampleBytes - 1, 'a'), Buffer.from('é')]);
  const sample = await sampleOf([body]);
  assert.ok(sample);
  assert.equal(sample.truncated, true);
  assert.equal(sample.text, 'a'.repeat(sampleBytes - 1));
});

test('describes a body that ends partway through a character as base64', async () => {
  const body = Buffer.from('é').subarray(0, 1);
  assert.equal((await sampleOf([body]))?.base64, body.toString('base64'));
});

test('keeps a leading byte order mark in the text', async () => {
  const body = Buffer.from('\uFEFF{}');
  assert.equal((await sampleOf([body]))?.text, '\uFEFF{}');
});

test('describes no body as undefined', async () => {
  assert.equal(await sampleOf([]), undefined);
});

test('describes what has arrived so far, as often as asked', async () => {
  const body = new PassThrough();
  const getBodySample = startBodySample(body);
  body.resume();
  body.write('abc');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(getBodySample()?.size, 3);
  body.end('def');
  await finished(body);
  assert.deepEqual(getBodySample(), {
    size: 6,
    sha256: sha256(Buffer.from('abcdef')),
    truncated: false,
    text: 'abcdef',
  });
});

test(
  'leaves the body paused, so a reader that starts a tick later still gets every chunk',
  { timeout: 5000 },
  async () => {
    const body = new PassThrough();
    const getBodySample = startBodySample(body);
    body.end('0014command=ls-refs\n');
    await new Promise((resolve) => setImmediate(resolve));

    const read: Buffer[] = [];
    const reader = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        read.push(chunk);
        callback();
      },
    });
    body.pipe(reader);
    await finished(reader);

    assert.equal(Buffer.concat(read).toString(), '0014command=ls-refs\n');
    assert.equal(getBodySample()?.text, '0014command=ls-refs\n');
  },
);
