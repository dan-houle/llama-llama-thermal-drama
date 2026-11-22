import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { HttpBindings } from '@hono/node-server';
import { Hono } from 'hono';
import { pino } from 'pino';
import { logRequests } from './logRequests.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// Everything the middleware and the routes log, parsed.
const lines: Record<string, unknown>[] = [];
const logger = pino({ level: 'debug' }, { write: (line: string) => lines.push(JSON.parse(line)) });

// The middleware, given the ID assignRequestId would give, in front of a route that logs through
// the request's logger and one whose client leaves before it answers.
let clientLeft = new AbortController();
const app = new Hono<GatewayEnv>();
app.use(async (c, next) => {
  c.set('reqId', 'request-1');
  await next();
});
app.use(logRequests(logger));
app.post('/route', (c) => {
  c.var.logger.info('from the route');
  return c.text('created', 201);
});
app.post('/client-leaves', (c) => {
  clientLeft.abort();
  return c.text('too late');
});

// node-server's request, with only what logRequests reads.
function nodeBindings(url: string): HttpBindings {
  const incoming = { url, socket: { remoteAddress: '192.0.2.1', remotePort: 50000 } };
  return { incoming } as unknown as HttpBindings;
}

beforeEach(() => {
  lines.length = 0;
  clientLeft = new AbortController();
});

test("logs the request, Claude Code's headers and the answer, each line with the request's reqId", async () => {
  await app.request(
    '/route?beta=true',
    {
      method: 'POST',
      headers: { host: 'localhost:4283', 'user-agent': 'claude-cli', authorization: 'Bearer x' },
    },
    nodeBindings('/route?beta=true'),
  );

  // pino's numbers: 20 is debug and 30 is info.
  assert.deepEqual(
    lines.map((line) => [line['level'], line['reqId'], line['msg']]),
    [
      [30, 'request-1', 'incoming request'],
      [20, 'request-1', 'client request'],
      [30, 'request-1', 'from the route'],
      [30, 'request-1', 'request completed'],
    ],
  );
  const [incoming, client, , completed] = lines;
  assert.deepEqual(incoming?.['req'], {
    method: 'POST',
    url: '/route?beta=true',
    host: 'localhost:4283',
    remoteAddress: '192.0.2.1',
    remotePort: 50000,
  });
  assert.equal(
    (client?.['clientRequestHeaders'] as Record<string, unknown>)['user-agent'],
    'claude-cli',
  );
  assert.equal(client?.['hasAuthorization'], true);
  assert.deepEqual(completed?.['res'], { statusCode: 201 });
  assert.equal(typeof completed?.['responseTime'], 'number');
});

test('logs client left, without a status, when the client left before the answer', async () => {
  await app.request(
    new Request('http://localhost/client-leaves', {
      method: 'POST',
      headers: { host: 'localhost:4283' },
      signal: clientLeft.signal,
    }),
    undefined,
    nodeBindings('/client-leaves'),
  );
  const last = lines.at(-1);
  assert.equal(last?.['msg'], 'client left');
  assert.equal(last?.['res'], undefined);
  assert.equal(typeof last?.['responseTime'], 'number');
});
