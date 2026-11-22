import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { Type } from 'typebox';
import { validateQuery } from './validateQuery.ts';

// The validator alone, in front of a route that answers with the query it checked.
const app = new Hono();
app.get(
  '/route',
  validateQuery(
    Type.Object({ count: Type.String({ pattern: '^[0-9]+$' }) }, { additionalProperties: false }),
  ),
  (c) => c.json(c.req.valid('query')),
);

async function answerFor(query: string): Promise<[number, string]> {
  const response = await app.request(`/route?${query}`);
  return [response.status, await response.text()];
}

test('passes a query its schema accepts, as strings', async () => {
  assert.deepEqual(await answerFor('count=1'), [200, '{"count":"1"}']);
});

test('answers 400 naming each field that failed, and refuses a repeated name', async () => {
  assert.deepEqual(await answerFor('count=one'), [
    400,
    'query/count must match pattern "^[0-9]+$"',
  ]);
  assert.deepEqual(await answerFor('count=1&count=2'), [400, 'query/count must be string']);
});
