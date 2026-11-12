import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { LlamaServer } from './LlamaServer.mock.ts';
import { requestUpstream } from './requestUpstream.ts';
import type { UpstreamRequestOptions } from './types/UpstreamRequestOptions.ts';

const llama = new LlamaServer();
// A port nothing listens on.
let closedPort: number;

before(async () => {
  await llama.start();
  const closed = createServer().listen(0, '127.0.0.1');
  await once(closed, 'listening');
  closedPort = (closed.address() as AddressInfo).port;
  closed.close();
});

after(async () => {
  await llama.stop();
});

beforeEach(() => {
  llama.mode = 'echo';
  llama.requests.length = 0;
});

// A request as buildUpstreamRequestOptions builds one.
function optionsFor(port: number): UpstreamRequestOptions {
  const body = '{"model":"qwen3.6","max_tokens":1}';
  return {
    host: '127.0.0.1',
    port,
    method: 'POST',
    path: '/v1/messages',
    headers: {
      authorization: 'Bearer llama-key',
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(body)),
    },
    body,
  };
}

async function readBody(response: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of response) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

test('sends llama-server exactly the request it was given, and resolves with its response', async () => {
  const options = optionsFor(llama.port);
  const response = await requestUpstream(options, new AbortController().signal);
  assert.equal(response.statusCode, 200);
  assert.equal(await readBody(response), options.body);

  assert.equal(llama.requests.length, 1);
  const [received] = llama.requests;
  assert.equal(received?.method, options.method);
  assert.equal(received?.url, options.path);
  // Node adds only these two for the connection.
  assert.deepEqual(received?.headers, {
    ...options.headers,
    host: `127.0.0.1:${llama.port}`,
    connection: 'keep-alive',
  });
  assert.equal(received?.body, options.body);
});

test("rejects when llama-server can't be reached", async () => {
  await assert.rejects(requestUpstream(optionsFor(closedPort), new AbortController().signal), {
    code: 'ECONNREFUSED',
  });
});

test(
  "waits for the response's first bytes, not just its headers, and drops the request when the signal aborts",
  { timeout: 5000 },
  async () => {
    llama.mode = 'headersOnly';
    const abortController = new AbortController();
    const received = once(llama.events, 'request');
    const pending = requestUpstream(optionsFor(llama.port), abortController.signal);
    await received;
    // Time for llama-server's headers to arrive.
    const first = await Promise.race([pending.then(() => 'resolved'), setTimeout(50, 'waiting')]);
    assert.equal(first, 'waiting');

    const closedEarly = once(llama.events, 'closedEarly');
    abortController.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    await closedEarly;
  },
);

test(
  "drops llama-server's request when the signal aborts before it answers",
  { timeout: 5000 },
  async () => {
    llama.mode = 'silent';
    const abortController = new AbortController();
    const received = once(llama.events, 'request');
    const pending = requestUpstream(optionsFor(llama.port), abortController.signal);
    await received;

    const closedEarly = once(llama.events, 'closedEarly');
    abortController.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    await closedEarly;
  },
);

test(
  "drops llama-server's request when the signal aborts mid-response",
  { timeout: 5000 },
  async () => {
    llama.mode = 'hold';
    const abortController = new AbortController();
    const response = await requestUpstream(optionsFor(llama.port), abortController.signal);
    assert.equal(response.headers['content-type'], 'text/event-stream');

    const closedEarly = once(llama.events, 'closedEarly');
    abortController.abort();
    await closedEarly;
  },
);
