import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { rejectUnknownHosts } from './rejectUnknownHosts.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// The middleware for every request, as buildApp has it, in front of a route that answers any
// request. isKnownHost's test has the hosts.
const app = new Hono<GatewayEnv>();
app.use(rejectUnknownHosts);
app.post('/route', (c) => c.json({ ok: true }));

async function answerFor(host: string, url = '/route'): Promise<[number, string]> {
  const response = await app.request(url, { method: 'POST', headers: { host } });
  return [response.status, await response.text()];
}

test('passes a request to a known host', async () => {
  assert.deepEqual(await answerFor('localhost:4283'), [200, '{"ok":true}']);
});

test('answers an unknown host exactly as an unknown path', async () => {
  assert.deepEqual(await answerFor('evil.example:4283'), [404, '404 Not Found']);
  assert.deepEqual(await answerFor('evil.example:4283', '/slots'), [404, '404 Not Found']);
  assert.deepEqual(await answerFor('localhost:4283', '/slots'), [404, '404 Not Found']);
});
