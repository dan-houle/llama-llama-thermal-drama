import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { limitBodySize } from './limitBodySize.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// The route answers without getting the body, so only limitBodySize can have got it.
const app = new Hono<GatewayEnv>();
app.post('/route', limitBodySize(10), (c) => c.text('ok'));

// Records whether c.req.raw.body was got, which starts node-server reading the body.
async function answerFor(
  body: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; text: string; bodyGot: boolean }> {
  const request = new Request('http://localhost/route', { method: 'POST', headers, body });
  let bodyGot = false;
  Object.defineProperty(request, 'body', {
    get: () => {
      bodyGot = true;
      return Reflect.get(Request.prototype, 'body', request);
    },
  });
  const response = await app.request(request);
  return { status: response.status, text: await response.text(), bodyGot };
}

test('answers 413 to a Content-Length over the limit without getting the body', async () => {
  assert.deepEqual(await answerFor('x'.repeat(11), { 'content-length': '11' }), {
    status: 413,
    text: 'Payload Too Large',
    bodyGot: false,
  });
});

test('passes a Content-Length up to the limit without getting the body', async () => {
  assert.deepEqual(await answerFor('x'.repeat(10), { 'content-length': '10' }), {
    status: 200,
    text: 'ok',
    bodyGot: false,
  });
});

test('reads a body without Content-Length, and answers 413 once it passes the limit', async () => {
  assert.deepEqual(await answerFor('x'.repeat(11)), {
    status: 413,
    text: 'Payload Too Large',
    bodyGot: true,
  });
  assert.deepEqual(await answerFor('x'.repeat(10)), { status: 200, text: 'ok', bodyGot: true });
});
