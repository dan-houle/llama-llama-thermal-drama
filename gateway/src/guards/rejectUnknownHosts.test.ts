import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { rejectUnknownHosts } from './rejectUnknownHosts.ts';

// The hook alone, in front of a route that answers any JSON body.
const app = Fastify();
app.addHook('onRequest', rejectUnknownHosts);
app.post('/route', async () => ({ ok: true }));
after(() => app.close());

async function statusCodeForHost(host: string, payload = '{}'): Promise<number> {
  const response = await app.inject({
    method: 'POST',
    url: '/route',
    headers: { host, 'content-type': 'application/json' },
    payload,
  });
  return response.statusCode;
}

test('passes requests to localhost, 127.0.0.1 or ltd-gateway, on any port', async () => {
  for (const host of [
    'localhost',
    'localhost:9930',
    '127.0.0.1',
    '127.0.0.1:9930',
    'ltd-gateway',
    'ltd-gateway:9930',
    'LocalHost:9930',
  ]) {
    assert.equal(await statusCodeForHost(host), 200, host);
  }
});

test('answers 404 to any other host', async () => {
  for (const host of [
    'evil.example',
    'evil.example:9930',
    'localhost.evil.example',
    '127.0.0.1.evil.example:9930',
    'localhost.',
    '[::1]:9930',
    'ltd-gateway.evil.example:9930',
  ]) {
    assert.equal(await statusCodeForHost(host), 404, host);
  }
});

test('answers an unknown host exactly as an unknown path', async () => {
  const cases: [string, string][] = [
    ['evil.example:9930', '/route'],
    ['evil.example:9930', '/slots'],
    ['localhost:9930', '/slots'],
  ];
  for (const [host, url] of cases) {
    const response = await app.inject({ method: 'POST', url, headers: { host }, payload: {} });
    assert.deepEqual(
      response.json(),
      { message: `Route POST:${url} not found`, error: 'Not Found', statusCode: 404 },
      `${host} ${url}`,
    );
  }
});

test('checks the host before the body', async () => {
  assert.equal(await statusCodeForHost('localhost:9930', '{'), 400);
  assert.equal(await statusCodeForHost('evil.example:9930', '{'), 404);
});
