// The proxy over loopback, with a client sending through it to a local TCP site. These open real
// sockets, so they run apart from the unit tests, with `pnpm test:integration`.
import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { setImmediate } from 'node:timers/promises';
import { pino } from 'pino';
import { buildProxyServer } from './buildProxyServer.ts';

let site: Server;
let siteTarget: string;
let siteConnections = 0;

before(async () => {
  // Half-open, so the site can still reply after the client has finished sending.
  site = createServer({ allowHalfOpen: true }, answerWithByteCount);
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  siteTarget = `127.0.0.1:${(site.address() as AddressInfo).port}`;
});

after(() => {
  site.close();
});

test(
  'relays bytes both ways and logs the tunnel once, when it closes',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);

    const { answer, reply } = await talkThroughProxy(port, connectTo(siteTarget), 'hello');

    assert.match(answer, /^HTTP\/1\.1 200 /);
    assert.equal(reply, 'received 5 bytes');
    const line = await logLine(lines, 'tunnel closed', t.signal);
    assert.equal(line['level'], 30);
    assert.equal(line['connect'], siteTarget);
    assert.equal(line['status'], 200);
    assert.equal(line['bytesSent'], 5);
    assert.equal(line['bytesReceived'], 'received 5 bytes'.length);
    assert.equal(typeof line['durationMs'], 'number');
    assert.equal(line['error'], undefined);
    assert.equal(lines.filter((l) => String(l['msg']).startsWith('tunnel ')).length, 1);
  },
);

test('relays bytes the client sends right behind the CONNECT', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);

  const { answer, reply } = await talkThroughProxy(port, `${connectTo(siteTarget)}hello`, '');

  assert.match(answer, /^HTTP\/1\.1 200 /);
  assert.equal(reply, 'received 5 bytes');
  const line = await logLine(lines, 'tunnel closed', t.signal);
  assert.equal(line['bytesSent'], 5);
});

test(
  "still carries the client's bytes after the site has finished sending",
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const { target, bytesReceived } = await startSiteThatFinishesFirst(t);
    // Half-open as well, so this client can still send once the proxy has finished sending to it.
    const client = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
    let received = '';
    client.on('data', (chunk: Buffer) => {
      received += String(chunk);
    });

    client.write(connectTo(target));
    await once(client, 'end');
    client.end('hello');

    assert.equal(received, 'HTTP/1.1 200 Connection Established\r\n\r\ndone sending');
    assert.equal(await bytesReceived, 5);
    const line = await logLine(lines, 'tunnel closed', t.signal);
    assert.equal(line['bytesSent'], 5);
    assert.equal(line['bytesReceived'], 'done sending'.length);
  },
);

test(
  'answers 502 when the site refuses the connection, and logs why',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const closedTarget = `127.0.0.1:${await closedPort()}`;

    const { answer } = await talkThroughProxy(port, connectTo(closedTarget), 'hello');

    assert.match(answer, /^HTTP\/1\.1 502 /);
    const line = await logLine(lines, 'tunnel failed', t.signal);
    assert.equal(line['level'], 40);
    assert.equal(line['connect'], closedTarget);
    assert.equal(line['status'], 502);
    assert.equal(line['bytesSent'], 0);
    assert.match(String(line['error']), /ECONNREFUSED/);
  },
);

test('answers 400 to a CONNECT target without a valid port', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const before = siteConnections;

  const { answer } = await talkThroughProxy(port, connectTo('127.0.0.1:0'), 'hello');

  assert.match(answer, /^HTTP\/1\.1 400 /);
  const line = await logLine(lines, 'tunnel failed', t.signal);
  assert.equal(line['status'], 400);
  assert.equal(line['connect'], '127.0.0.1:0');
  assert.equal(siteConnections, before);
});

test('refuses a request that is not a CONNECT, and logs it', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const before = siteConnections;
  const url = `http://${siteTarget}/`;

  const { answer, reply } = await talkThroughProxy(
    port,
    `GET ${url} HTTP/1.1\r\nHost: ${siteTarget}\r\n\r\n`,
    '',
  );

  assert.match(answer, /^HTTP\/1\.1 403 /);
  assert.equal(reply, 'ltd-egress: only CONNECT is allowed\n');
  const line = await logLine(lines, 'request refused', t.signal);
  assert.equal(line['level'], 40);
  assert.equal(line['method'], 'GET');
  assert.equal(line['url'], url);
  assert.equal(line['status'], 403);
  assert.equal(siteConnections, before);
});

test(
  "logs a tunnel the client cuts off as failed, and the client's error at trace",
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const client = connect(port, '127.0.0.1');
    client.write(connectTo(siteTarget));
    const [answer] = (await once(client, 'data')) as [Buffer];
    assert.match(String(answer), /^HTTP\/1\.1 200 /);

    client.resetAndDestroy();

    const line = await logLine(lines, 'tunnel failed', t.signal);
    assert.equal(line['status'], 200);
    assert.equal(typeof line['error'], 'string');
    const trace = await logLine(lines, 'client socket error', t.signal);
    assert.equal(trace['level'], 10);
    assert.equal(trace['connect'], siteTarget);
    assert.match(String((trace['err'] as { message: unknown }).message), /ECONNRESET/);
  },
);

// A proxy with its own log, so each test sees only its own lines.
async function startProxy(
  t: TestContext,
): Promise<{ port: number; lines: Record<string, unknown>[] }> {
  const lines: Record<string, unknown>[] = [];
  const logger = pino(
    { level: 'trace', base: null },
    { write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>) },
  );
  const proxy = buildProxyServer({ logger });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => {
    proxy.closeAllConnections();
    proxy.close();
  });
  return { port: (proxy.address() as AddressInfo).port, lines };
}

// The first line with this message, waiting for it: a tunnel logs once both its sockets have closed,
// which can be after the client has finished. The test's signal ends the wait if the test times out,
// since node:test can't stop a loop that keeps scheduling itself.
async function logLine(
  lines: Record<string, unknown>[],
  message: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  for (;;) {
    const line = lines.find((l) => l['msg'] === message);
    if (line !== undefined) {
      return line;
    }
    await setImmediate(undefined, { signal });
  }
}

function connectTo(target: string): string {
  return `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`;
}

/**
 * Sends a request to the proxy and reads its answer. After a 200 it sends the payload through the
 * tunnel and finishes sending. Either way it reads until the connection ends. The answer is the
 * proxy's response head, and the reply is everything after it.
 */
async function talkThroughProxy(
  port: number,
  request: string,
  payload: string,
): Promise<{ answer: string; reply: string }> {
  const client = connect(port, '127.0.0.1');
  client.write(request);
  let received = '';
  let answer: string | undefined;
  for await (const chunk of client) {
    received += String(chunk);
    const headEnd = received.indexOf('\r\n\r\n');
    if (answer === undefined && headEnd >= 0) {
      answer = received.slice(0, headEnd + 4);
      received = received.slice(headEnd + 4);
      if (answer.startsWith('HTTP/1.1 200 ')) {
        client.end(payload);
      }
    }
  }
  return { answer: answer ?? received, reply: received };
}

// Reads until the client finishes sending, then replies with how many bytes it got and closes.
function answerWithByteCount(socket: Socket): void {
  siteConnections += 1;
  let received = 0;
  // A client that resets is one of the cases above.
  socket.on('error', () => {});
  socket.on('data', (chunk: Buffer) => {
    received += chunk.length;
  });
  socket.on('end', () => {
    socket.end(`received ${received} bytes`);
  });
}

// A site that sends its reply and finishes sending as soon as a client connects, then counts what
// the client sends it until the client finishes too.
async function startSiteThatFinishesFirst(
  t: TestContext,
): Promise<{ target: string; bytesReceived: Promise<number> }> {
  const { promise: bytesReceived, resolve } = Promise.withResolvers<number>();
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    let received = 0;
    socket.end('done sending');
    socket.on('data', (chunk: Buffer) => {
      received += chunk.length;
    });
    socket.on('end', () => {
      resolve(received);
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  return { target: `127.0.0.1:${(server.address() as AddressInfo).port}`, bytesReceived };
}

// A port nothing listens on, from a server that listened briefly.
async function closedPort(): Promise<number> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}
