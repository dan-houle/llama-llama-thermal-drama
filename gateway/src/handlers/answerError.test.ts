import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { buildLoggerMock } from '../log/Logger.mock.ts';
import { answerError } from './answerError.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

let logger = buildLoggerMock();

// Routes that throw what the gateway's checks and handlers throw, with answerError as the app's.
const cause = new Error('connect ECONNREFUSED 127.0.0.1:5262');
const bug = new Error('a bug');
const app = new Hono<GatewayEnv>();
// Stands in for assignRequestId and logRequests.
app.use(async (c, next) => {
  c.set('reqId', 'request-1');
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
  throw bug;
});
app.onError(answerError);

beforeEach(() => {
  logger = buildLoggerMock();
});

async function answerFor(url: string): Promise<[number, string]> {
  const response = await app.request(url);
  return [response.status, await response.text()];
}

test('answers a refusal as Hono does, and logs its reason at info', async () => {
  assert.deepEqual(await answerFor('/refused'), [400, 'body/model must be string']);
  assert.deepEqual(
    logger.info.mock.calls.map((call) => call.arguments),
    [
      [
        { reqId: 'request-1', res: { statusCode: 400 }, err: undefined },
        'body/model must be string',
      ],
    ],
  );
  assert.equal(logger.error.mock.callCount(), 0);
});

test('logs a 5xx at error, with its cause, which only the log gets', async () => {
  assert.deepEqual(await answerFor('/upstream-failed'), [
    502,
    "upstream didn't answer the gateway's request",
  ]);
  assert.deepEqual(
    logger.error.mock.calls.map((call) => call.arguments),
    [
      [
        { reqId: 'request-1', res: { statusCode: 502 }, err: cause },
        "upstream didn't answer the gateway's request",
      ],
    ],
  );
  assert.equal(logger.info.mock.callCount(), 0);
});

test("keeps a prepared answer's headers, and logs its status text when it has no message", async () => {
  const response = await app.request('/prepared-answer');
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('www-authenticate'), 'Bearer realm=""');
  assert.equal(logger.info.mock.calls[0]?.arguments[1], 'Unauthorized');
});

test('answers any other error with 500, and logs it at error', async () => {
  assert.deepEqual(await answerFor('/bug'), [500, 'Internal Server Error']);
  assert.deepEqual(
    logger.error.mock.calls.map((call) => call.arguments),
    [[{ reqId: 'request-1', err: bug }, 'request failed']],
  );
});
