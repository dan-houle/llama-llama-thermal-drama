import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { requireJsonContentType } from './requireJsonContentType.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// The middleware alone, in front of a route that answers any request. isJsonContentType's test has
// the media types.
const app = new Hono<GatewayEnv>();
app.post('/route', requireJsonContentType, (c) => c.text('ok'));

async function answerFor(contentType: string): Promise<[number, string]> {
  const response = await app.request('/route', {
    method: 'POST',
    headers: { 'content-type': contentType },
  });
  return [response.status, await response.text()];
}

test('passes application/json', async () => {
  assert.deepEqual(await answerFor('application/json; charset=utf-8'), [200, 'ok']);
});

test('answers 415 to any other media type', async () => {
  assert.deepEqual(await answerFor('text/plain'), [415, 'Content-Type must be application/json']);
});
