import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { assignRequestId } from './assignRequestId.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// The middleware alone, in front of a route that answers with the request's ID.
const app = new Hono<GatewayEnv>();
app.use(assignRequestId);
app.get('/route', (c) => c.text(c.var.reqId));

const uuidV7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('gives each request a new UUIDv7, whatever ID the client sends, and adds no header', async () => {
  const first = await app.request('/route', {
    headers: { 'request-id': 'client-chosen', 'x-request-id': 'client-chosen' },
  });
  const second = await app.request('/route');
  const [firstId, secondId] = [await first.text(), await second.text()];

  assert.match(firstId, uuidV7);
  assert.match(secondId, uuidV7);
  assert.notEqual(firstId, secondId);
  assert.deepEqual([...first.headers.keys()], ['content-type']);
});
