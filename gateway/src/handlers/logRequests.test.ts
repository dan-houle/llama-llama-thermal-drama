import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { HttpBindings } from '@hono/node-server';
import { Hono } from 'hono';
import type { Logger } from 'ltd-logger/types/Logger';
import { clientRequestHeaderFields } from '../core/log/clientRequestHeaderFields.ts';
import { buildLoggerMock } from '../log/Logger.mock.ts';
import { logRequests } from './logRequests.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// node-server's response, with only what logRequests reads.
type ResponseStandIn = EventEmitter & { writableFinished: boolean };

// node-server closes its response once it has sent the body, or when the client leaves.
function close(outgoing: ResponseStandIn, finished: boolean): void {
  outgoing.writableFinished = finished;
  outgoing.emit('close');
}

function buildTestApp(logger: Logger): Hono<GatewayEnv> {
  const app = new Hono<GatewayEnv>();
  // Stands in for assignRequestId.
  app.use(async (c, next) => {
    c.set('reqId', 'request-1');
    await next();
  });
  app.use(logRequests(logger));
  app.post('/route', (c) => {
    c.var.logger.info({ reqId: c.var.reqId }, 'from the route');
    return c.text('created', 201);
  });
  app.post('/client-leaves', (c) => {
    // As a client leaving while the route waits for llama-server.
    close(c.env.outgoing as unknown as ResponseStandIn, false);
    return c.text('too late');
  });
  return app;
}

// Sends a request with node-server's bindings, and returns the response for the test to close.
async function send(
  app: Hono<GatewayEnv>,
  url: string,
  headers: Record<string, string> = {},
): Promise<ResponseStandIn> {
  const incoming = { url, socket: { remoteAddress: '192.0.2.1', remotePort: 50000 } };
  const outgoing: ResponseStandIn = Object.assign(new EventEmitter(), { writableFinished: false });
  await app.request(url, { method: 'POST', headers: { host: 'localhost:4283', ...headers } }, {
    incoming,
    outgoing,
  } as unknown as HttpBindings);
  return outgoing;
}

test("logs the request, Claude Code's headers, and once it's sent, the answer, each with the request's reqId", async () => {
  const logger = buildLoggerMock();
  const headers = { host: 'localhost:4283', 'user-agent': 'claude-cli', authorization: 'Bearer x' };
  const outgoing = await send(buildTestApp(logger), '/route?beta=true', headers);

  assert.deepEqual(
    logger.info.mock.calls.map((call) => call.arguments),
    [
      [
        {
          reqId: 'request-1',
          req: {
            method: 'POST',
            url: '/route?beta=true',
            host: 'localhost:4283',
            remoteAddress: '192.0.2.1',
            remotePort: 50000,
          },
        },
        'incoming request',
      ],
      // The route logs through the logger logRequests set.
      [{ reqId: 'request-1' }, 'from the route'],
    ],
  );
  assert.deepEqual(
    logger.debug.mock.calls.map((call) => call.arguments),
    [[{ reqId: 'request-1', ...clientRequestHeaderFields(headers) }, 'client request']],
  );

  close(outgoing, true);
  const [fields, message] = logger.info.mock.calls.at(-1)?.arguments ?? [];
  const { responseTime, ...otherFields } = fields ?? {};
  assert.equal(message, 'request completed');
  assert.deepEqual(otherFields, { reqId: 'request-1', res: { statusCode: 201 } });
  assert.equal(typeof responseTime, 'number');
});

test('logs client left, without a status, when the response closes unfinished, during the route or after', async () => {
  const logger = buildLoggerMock();
  const app = buildTestApp(logger);
  await send(app, '/client-leaves');
  close(await send(app, '/route'), false);

  const messages = logger.info.mock.calls.map((call) => call.arguments[1]);
  assert.deepEqual(messages, [
    'incoming request',
    'client left',
    'incoming request',
    'from the route',
    'client left',
  ]);
  for (const call of logger.info.mock.calls.filter((call) => call.arguments[1] === 'client left')) {
    const { responseTime, ...otherFields } = call.arguments[0];
    assert.deepEqual(otherFields, { reqId: 'request-1' });
    assert.equal(typeof responseTime, 'number');
  }
});
