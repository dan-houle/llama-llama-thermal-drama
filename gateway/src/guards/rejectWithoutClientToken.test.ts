import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { defaults } from '../config/defaults.ts';
import { rejectWithoutClientToken } from './rejectWithoutClientToken.ts';

// The hook alone, in front of a route that counts the requests it gets.
const route = mock.fn(async () => ({ ok: true }));
const app = Fastify();
app.decorate('config', {
  ...defaults,
  GATEWAY_CLIENT_TOKEN: 'client-token',
  UPSTREAM_API_KEY: 'llama-key',
});
app.addHook('onRequest', rejectWithoutClientToken);
app.post('/route', route);
after(() => app.close());

async function statusCodeFor(headers: Record<string, string>): Promise<number> {
  const response = await app.inject({ method: 'POST', url: '/route', headers, payload: {} });
  return response.statusCode;
}

test('passes a request with the token as a bearer token', async () => {
  assert.equal(await statusCodeFor({ authorization: 'Bearer client-token' }), 200);
});

test("answers 401 to a request without exactly the token, which the route doesn't see", async () => {
  route.mock.resetCalls();
  for (const headers of [
    {},
    { authorization: 'Bearer other-token' },
    { authorization: 'client-token' },
    { authorization: 'bearer client-token' },
    { authorization: 'Bearer client-token ' },
    { authorization: 'Bearer llama-key' },
    { 'x-api-key': 'client-token' },
  ]) {
    assert.equal(await statusCodeFor(headers), 401, JSON.stringify(headers));
  }
  assert.equal(route.mock.callCount(), 0);
});
