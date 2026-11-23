import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { pino } from 'pino';
import { answerError } from './answerError.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

const lines: Record<string, unknown>[] = [];
const logger = pino({ level: 'info' }, { write: (line: string) => lines.push(JSON.parse(line)) });

// Routes that throw what the gateway's checks and handlers throw, with answerError as the app's.
const cause = new Error('connect ECONNREFUSED 127.0.0.1:5262');
const app = new Hono<GatewayEnv>();
app.use(async (c, next) => {
  c.set('logger', logger);
  await next();
});
app.get('/refused', () => {
  throw new HTTPException(400, { message: 'body/model must be string' });
});
app.get('/upstream-failed', () => {
  throw new HTTPException(502, { message: "upstream didn't answer the gateway's request", cause });
});
app.get('/prepared-answer', () => {
  const res = new Response('Unauthorized', {
    status: 401,
    headers: { 'www-authenticate': 'Bearer realm=""' },
  });
  throw new HTTPException(401, { res });
});
app.get('/bug', () => {
  throw new Error('a bug');
});
app.onError(answerError);

beforeEach(() => {
  lines.length = 0;
});

async function answerFor(url: string): Promise<[number, string]> {
  const response = await app.request(url);
  return [response.status, await response.text()];
}

test('answers a refusal as Hono does, and logs its reason at info', async () => {
  assert.deepEqual(await answerFor('/refused'), [400, 'body/model must be string']);
  // pino's numbers: 30 is info.
  assert.deepEqual(
    lines.map((line) => [line['level'], line['res'], line['msg']]),
    [[30, { statusCode: 400 }, 'body/model must be string']],
  );
});

test('logs a 5xx at error, with its cause, which only the log gets', async () => {
  assert.deepEqual(await answerFor('/upstream-failed'), [
    502,
    "upstream didn't answer the gateway's request",
  ]);
  const [line] = lines;
  // pino's numbers: 50 is error.
  assert.equal(line?.['level'], 50);
  assert.equal(line?.['msg'], "upstream didn't answer the gateway's request");
  assert.equal((line?.['err'] as Record<string, unknown>)['message'], cause.message);
});

test("keeps a prepared answer's headers, and logs its status text when it has no message", async () => {
  const response = await app.request('/prepared-answer');
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('www-authenticate'), 'Bearer realm=""');
  assert.equal(lines[0]?.['msg'], 'Unauthorized');
});

test('answers any other error with 500, and logs it at error', async () => {
  assert.deepEqual(await answerFor('/bug'), [500, 'Internal Server Error']);
  const [line] = lines;
  assert.equal(line?.['level'], 50);
  assert.equal(line?.['msg'], 'request failed');
  assert.equal((line?.['err'] as Record<string, unknown>)['message'], 'a bug');
});
