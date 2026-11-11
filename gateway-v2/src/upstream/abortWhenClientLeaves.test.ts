import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer, request, type ClientRequest, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { abortWhenClientLeaves } from './abortWhenClientLeaves.ts';

// Hands each response, and its signal, to the test that sent the request.
const responses = new EventEmitter();
const server = createServer((_request, response) => {
  responses.emit('response', response, abortWhenClientLeaves(response));
});

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await once(server, 'close');
});

async function startRequest(): Promise<{
  clientRequest: ClientRequest;
  response: ServerResponse;
  signal: AbortSignal;
}> {
  const received = once(responses, 'response');
  const clientRequest = request({
    port: (server.address() as AddressInfo).port,
    method: 'POST',
  });
  clientRequest.on('error', () => {});
  clientRequest.end();
  const [response, signal] = (await received) as [ServerResponse, AbortSignal];
  return { clientRequest, response, signal };
}

test('aborts when the client leaves before its response has finished', async () => {
  const { clientRequest, response, signal } = await startRequest();
  const closed = once(response, 'close');
  clientRequest.destroy();
  await closed;
  assert.equal(signal.aborted, true);
});

test("doesn't abort when the response finishes", async () => {
  const { response, signal } = await startRequest();
  const closed = once(response, 'close');
  response.end('done');
  await closed;
  assert.equal(signal.aborted, false);
});
