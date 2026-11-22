import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { pino } from 'pino';
import { Type } from 'typebox';
import type { GatewayEnv } from './types/GatewayEnv.ts';
import { validateBody } from './validateBody.ts';

// Everything the validator logs, parsed.
const logLines: Record<string, unknown>[] = [];
const logger = pino(
  { level: 'trace' },
  { write: (line: string) => logLines.push(JSON.parse(line)) },
);

// The validator alone, with what logRequests gives each request, in front of a route that answers
// with the body it checked.
const app = new Hono<GatewayEnv>();
app.use(async (c, next) => {
  c.set('logger', logger);
  await next();
});
app.post(
  '/route',
  validateBody(
    Type.Object({ count: Type.Integer(), name: Type.String() }, { additionalProperties: false }),
  ),
  (c) => c.json(c.req.valid('json')),
);

beforeEach(() => {
  logLines.length = 0;
});

async function answerFor(body: string): Promise<[number, string]> {
  const response = await app.request('/route', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
  return [response.status, await response.text()];
}

function loggedBodies(): unknown[] {
  return logLines
    .filter((line) => line['msg'] === 'client request body')
    .map((line) => line['clientRequestBody']);
}

test('passes a body its schema accepts, as sent, and logs it at trace', async () => {
  assert.deepEqual(await answerFor('{"count":1,"name":"a"}'), [200, '{"count":1,"name":"a"}']);
  assert.deepEqual(loggedBodies(), [{ count: 1, name: 'a' }]);
});

test('answers 400 naming each field the schema refuses, without converting, and still logs the body', async () => {
  assert.deepEqual(await answerFor('{"count":"1","name":7}'), [
    400,
    'body/count must be integer, body/name must be string',
  ]);
  assert.deepEqual(loggedBodies(), [{ count: '1', name: 7 }]);
});

test("answers 400 to a body that isn't JSON, and doesn't log it", async () => {
  assert.deepEqual(await answerFor('{"count":'), [400, 'Malformed JSON in request body']);
  assert.deepEqual(loggedBodies(), []);
});
