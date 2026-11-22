import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { Type } from 'typebox';
import { validateHeaders } from './validateHeaders.ts';

// The validator alone, in front of a route that answers with the header it checked.
const app = new Hono();
app.get(
  '/route',
  validateHeaders(Type.Object({ 'x-count': Type.String({ pattern: '^[0-9]+$' }) })),
  (c) => c.json(c.req.valid('header')['x-count']),
);

async function answerFor(headers: Record<string, string>): Promise<[number, string]> {
  const response = await app.request('/route', { headers });
  return [response.status, await response.text()];
}

test('passes headers their schema accepts, whatever case the client sends their names in', async () => {
  assert.deepEqual(await answerFor({ 'X-Count': '1' }), [200, '"1"']);
});

test('answers 400 naming each field that failed, but not its value', async () => {
  assert.deepEqual(await answerFor({ 'x-count': 'secret-count' }), [
    400,
    'headers/x-count must match pattern "^[0-9]+$"',
  ]);
});
