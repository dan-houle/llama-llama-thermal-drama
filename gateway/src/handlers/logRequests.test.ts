import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { HttpBindings } from '@hono/node-server';
import { Hono } from 'hono';
import { pino } from 'pino';
import { logRequests } from './logRequests.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// node-server's response, with only what logRequests reads.
type ResponseStandIn = EventEmitter & { writableFinished: boolean };

// node-server closes its response once it has sent the body, or when the client leaves.
function close(outgoing: ResponseStandIn, finished: boolean): void {
  outgoing.writableFinished = finished;
  outgoing.emit('close');
}

const lines: Record<string, unknown>[] = [];
const logger = pino({ level: 'debug' }, { write: (line: string) => lines.push(JSON.parse(line)) });

const app = new Hono<GatewayEnv>();
// Stands in for assignRequestId.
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
  // As a client leaving while the route waits for llama-server.
  close(c.env.outgoing as unknown as ResponseStandIn, false);
  return c.text('too late');
});

// Sends a request with node-server's bindings, and returns the response for the test to close.
async function send(url: string, headers: Record<string, string> = {}): Promise<ResponseStandIn> {
  const incoming = { url, socket: { remoteAddress: '192.0.2.1', remotePort: 50000 } };
  const outgoing: ResponseStandIn = Object.assign(new EventEmitter(), { writableFinished: false });
  await app.request(url, { method: 'POST', headers: { host: 'localhost:4283', ...headers } }, {
    incoming,
    outgoing,
  } as unknown as HttpBindings);
  return outgoing;
}

beforeEach(() => {
  lines.length = 0;
});

test("logs the request, Claude Code's headers, and once it's sent, the answer, each line with the request's reqId", async () => {
  const outgoing = await send('/route?beta=true', {
    'user-agent': 'claude-cli',
    authorization: 'Bearer x',
  });
  const logged = (): unknown[][] =>
    lines.map((line) => [line['level'], line['reqId'], line['msg']]);

  // pino's numbers: 20 is debug and 30 is info.
  assert.deepEqual(logged(), [
    [30, 'request-1', 'incoming request'],
    [20, 'request-1', 'client request'],
    [30, 'request-1', 'from the route'],
  ]);
  close(outgoing, true);
  assert.deepEqual(logged().at(-1), [30, 'request-1', 'request completed']);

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

test('logs client left, without a status, when the response closes unfinished, during the route or after', async () => {
  await send('/client-leaves');
  const leftDuringRoute = lines.at(-1);
  close(await send('/route'), false);
  const leftAfterRoute = lines.at(-1);

  for (const left of [leftDuringRoute, leftAfterRoute]) {
    assert.equal(left?.['msg'], 'client left');
    assert.equal(left?.['res'], undefined);
    assert.equal(typeof left?.['responseTime'], 'number');
  }
  assert.equal(lines.filter((line) => line['msg'] === 'request completed').length, 0);
});
