import { after, before, beforeEach, mock, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { LookupAddress } from 'node:dns';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import * as https from 'node:https';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { duplexPair, Writable, type Duplex } from 'node:stream';
import { connect as connectTls, type TLSSocket } from 'node:tls';
import { setImmediate, setTimeout as delay } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { formatJsonLine } from 'ltd-logger/formatJsonLine';
import { redactKeys } from 'ltd-logger/redactKeys';
import { StreamLogger } from 'ltd-logger/StreamLogger';
import { issueCertificates } from '../certs/issueCertificates.ts';
import { connectRefusalReason } from '../policy/connectRefusalReason.ts';
import { credentialHeaders } from '../policy/credentialHeaders.ts';
import { exampleAllowlist } from '../policy/exampleAllowlist.mock.ts';
import { requestRefusalReason } from '../policy/requestRefusalReason.ts';
import type { Timeouts } from '../tunnel/types/Timeouts.ts';

// The proxy's certificates and the site's, each from its own CA. The proxy checks the site's names,
// so the site's certificate names every host a test sends a request to.
const proxyCertificates = issueCertificates(['registry.npmjs.org']);
const siteCertificates = issueCertificates(['registry.npmjs.org', 'github.com']);

// The resolver answers each lookup with lookupAnswer, a public address unless a test says
// otherwise, so no test depends on real DNS.
const publicAddress = '104.16.4.34';
let lookupAnswer: () => Promise<LookupAddress[]>;
mock.module('node:dns/promises', {
  exports: { lookup: () => lookupAnswer() },
});

// A test site can't stand in for an allowed host on port 443, so each request the proxy sends goes
// to redirectPort on loopback, trusting trustedSiteCa. The TLS name and Host stay as the proxy set
// them. siteRequests records the name and address the proxy meant to reach.
const siteRequests: { name: string; address: string }[] = [];
let redirectPort = 0;
let trustedSiteCa: string | undefined;
mock.module('node:https', {
  exports: {
    ...https,
    request: (options: https.RequestOptions) => {
      siteRequests.push({ name: String(options.servername), address: String(options.host) });
      return https.request({
        ...options,
        host: '127.0.0.1',
        port: redirectPort,
        ca: trustedSiteCa,
      });
    },
  },
});
// Each check the proxy imports is the real one, imported above, unless a test sets throwingCheck to
// make it throw.
let throwingCheck: 'connectRefusalReason' | 'requestRefusalReason' | undefined;
mock.module('../policy/connectRefusalReason.ts', {
  exports: {
    connectRefusalReason: (...args: Parameters<typeof connectRefusalReason>) => {
      if (throwingCheck === 'connectRefusalReason') {
        throw new Error('connectRefusalReason threw');
      }
      return connectRefusalReason(...args);
    },
  },
});
mock.module('../policy/requestRefusalReason.ts', {
  exports: {
    requestRefusalReason: (request: Parameters<typeof requestRefusalReason>[0]) => {
      if (throwingCheck === 'requestRefusalReason') {
        throw new Error('requestRefusalReason threw');
      }
      return requestRefusalReason(request);
    },
  },
});
const { buildProxyServer } = await import('./buildProxyServer.ts');

const allowedTarget = 'registry.npmjs.org:443';
let site: https.Server;
let sitePort: number;

before(async () => {
  site = https.createServer(
    { cert: siteCertificates.leafCert, key: siteCertificates.leafKey },
    answerSiteRequest,
  );
  site.listen(0, '127.0.0.1');
  await once(site, 'listening');
  sitePort = (site.address() as AddressInfo).port;
});

beforeEach(() => {
  throwingCheck = undefined;
  lookupAnswer = async () => [{ address: publicAddress, family: 4 }];
  redirectPort = sitePort;
  trustedSiteCa = siteCertificates.caCert;
});

after(() => {
  site.closeAllConnections();
  site.close();
});

test(
  'forwards a request in a tunnel to the CONNECT host, and logs the request and the tunnel',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteRequestsBefore = siteRequests.length;

    const { head, body } = await requestThroughProxy(
      port,
      'GET /lodash?x=1 HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n\r\n',
    );

    assert.match(head, /^HTTP\/1\.1 200 /);
    const echo = JSON.parse(body) as Record<string, unknown>;
    assert.equal(echo['method'], 'GET');
    assert.equal(echo['url'], '/lodash?x=1');
    assert.equal(echo['servername'], 'registry.npmjs.org');
    assert.equal(echo['host'], 'registry.npmjs.org');
    assert.deepEqual(siteRequests.slice(siteRequestsBefore), [
      { name: 'registry.npmjs.org', address: publicAddress },
    ]);

    const request = await logLine(lines, 'request completed', t.signal);
    assert.equal(request['level'], 30);
    assert.equal(request['host'], 'registry.npmjs.org');
    assert.equal(request['address'], publicAddress);
    assert.equal(request['sni'], 'registry.npmjs.org');
    assert.equal(request['method'], 'GET');
    assert.equal(request['path'], '/lodash?x=1');
    assert.deepEqual(request['headers'], {
      host: ['registry.npmjs.org'],
      connection: ['close'],
    });
    assert.equal(request['body'], undefined);
    assert.equal(request['status'], 200);
    assert.equal(request['responseBytes'], Buffer.byteLength(body));
    assert.equal(typeof request['durationMs'], 'number');
    assert.equal(request['reason'], undefined);
    assert.equal(request['error'], undefined);

    const tunnel = await logLine(lines, 'tunnel closed', t.signal);
    assert.equal(tunnel['level'], 30);
    assert.equal(tunnel['connect'], allowedTarget);
    assert.equal(tunnel['status'], 200);
    assert.equal(tunnel['error'], undefined);
    assert.equal(tunnel['requests'], 1);
  },
);

test(
  'streams a request body to the site, and logs a sample of it',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteRequestsBefore = siteRequests.length;
    const size = 1024 * 1024;

    // A git fetch's POST, the one request with a body that the rules allow.
    const { head, body } = await requestThroughProxy(
      port,
      'POST /octocat/Hello-World.git/git-upload-pack HTTP/1.1\r\nHost: github.com\r\n' +
        `Connection: close\r\nContent-Length: ${size}\r\n\r\n${'x'.repeat(size)}`,
      'github.com',
    );

    assert.match(head, /^HTTP\/1\.1 200 /);
    const echo = JSON.parse(body) as Record<string, unknown>;
    assert.equal(echo['method'], 'POST');
    assert.equal(echo['bodyBytes'], size);
    assert.deepEqual(siteRequests.slice(siteRequestsBefore), [
      { name: 'github.com', address: publicAddress },
    ]);
    const line = await logLine(lines, 'request completed', t.signal);
    assert.deepEqual(line['body'], {
      size,
      sha256: createHash('sha256').update('x'.repeat(size)).digest('hex'),
      truncated: true,
      text: 'x'.repeat(64 * 1024),
    });
  },
);

test(
  'sends the CONNECT host as Host, without a port the client named, and drops hop-by-hop headers both ways',
  { timeout: 5000 },
  async (t) => {
    const { port } = await startProxy(t);

    const { head, body } = await requestThroughProxy(
      port,
      'GET / HTTP/1.1\r\nHost: registry.npmjs.org:443\r\nConnection: close, x-hop\r\n' +
        'X-Hop: 1\r\nKeep-Alive: timeout=5\r\nX-Kept: 1\r\n\r\n',
    );

    const echo = JSON.parse(body) as Record<string, unknown>;
    const headers = echo['headers'] as Record<string, unknown>;
    assert.equal(headers['host'], 'registry.npmjs.org');
    assert.equal(headers['x-hop'], undefined);
    assert.equal(headers['keep-alive'], undefined);
    assert.equal(headers['x-kept'], '1');
    // The site's echo names x-site-hop in its own Connection header.
    assert.doesNotMatch(head, /x-site-hop/i);
    assert.match(head, /^x-site-kept: 1$/im);
  },
);

test('sends no credential headers to the site', { timeout: 5000 }, async (t) => {
  const { port } = await startProxy(t);

  const { body } = await requestThroughProxy(
    port,
    'GET / HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n' +
      'Authorization: Bearer abc\r\nProxy-Authorization: Basic abc\r\nCookie: session=abc\r\n' +
      'X-Api-Key: abc\r\nX-Kept: 1\r\n\r\n',
  );

  const echo = JSON.parse(body) as Record<string, unknown>;
  const headers = echo['headers'] as Record<string, unknown>;
  for (const name of ['authorization', 'proxy-authorization', 'cookie', 'x-api-key']) {
    assert.equal(headers[name], undefined, name);
  }
  assert.equal(headers['x-kept'], '1');
});

test(
  "keeps a tunnel's connections to the site to itself, reused between its requests and closed with it",
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteSockets = new Map<string, Socket>();
    const recordSocket = (req: IncomingMessage) => {
      siteSockets.set(String(req.url), req.socket);
    };
    site.on('request', recordSocket);
    t.after(() => site.off('request', recordSocket));
    const first = await openTunnel(port);
    first.resume();

    // The first tunnel stays open, with its connection to the site idle.
    first.write('GET /first HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
    while (!lines.some((line) => line['msg'] === 'request completed')) {
      await setImmediate(undefined, { signal: t.signal });
    }
    await requestThroughProxy(
      port,
      'GET /other-tunnel HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n\r\n',
    );
    first.write(
      'GET /first-again HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n\r\n',
    );
    await untilClosed(first);

    const firstSocket = siteSockets.get('/first');
    assert.ok(firstSocket !== undefined);
    assert.equal(siteSockets.get('/first-again'), firstSocket);
    assert.notEqual(siteSockets.get('/other-tunnel'), firstSocket);
    if (!firstSocket.closed) {
      await once(firstSocket, 'close', { signal: t.signal });
    }
  },
);

test(
  'refuses a Host that is not the CONNECT host once its body has arrived, reaches no site, and logs the names',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteRequestsBefore = siteRequests.length;
    const size = 1024 * 1024;

    const { head, body } = await requestThroughProxy(
      port,
      'POST /upload?x=1 HTTP/1.1\r\nHost: discord.com\r\n' +
        `Content-Length: ${size}\r\n\r\n${'x'.repeat(size)}`,
    );

    assert.match(head, /^HTTP\/1\.1 403 /);
    assert.equal(body, "ltd-egress: Host doesn't match the tunnel\n");
    assert.equal(siteRequests.length, siteRequestsBefore);
    const line = await logLine(lines, 'request refused', t.signal);
    assert.equal(line['level'], 40);
    assert.equal(line['host'], 'registry.npmjs.org');
    assert.equal(line['sni'], 'registry.npmjs.org');
    assert.equal(line['method'], 'POST');
    assert.equal(line['path'], '/upload?x=1');
    assert.deepEqual(line['headers'], {
      host: ['discord.com'],
      'content-length': [String(size)],
    });
    const sample = line['body'] as Record<string, unknown>;
    assert.equal(sample['size'], size);
    assert.equal(sample['truncated'], true);
    assert.equal(line['status'], 403);
    assert.equal(line['responseBytes'], 0);
    assert.equal(typeof line['durationMs'], 'number');
    assert.equal(line['reason'], "Host doesn't match the tunnel");
    assert.equal(line['error'], undefined);
  },
);

test('refuses CDN fronting, an SNI that is not the CONNECT host', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const siteRequestsBefore = siteRequests.length;

  const { head, body } = await requestThroughProxy(
    port,
    'GET / HTTP/1.1\r\nHost: discord.com\r\n\r\n',
    'registry.npmjs.org',
    'discord.com',
  );

  assert.match(head, /^HTTP\/1\.1 403 /);
  assert.equal(body, "ltd-egress: SNI doesn't match the tunnel\n");
  assert.equal(siteRequests.length, siteRequestsBefore);
  const line = await logLine(lines, 'request refused', t.signal);
  assert.equal(line['host'], 'registry.npmjs.org');
  assert.equal(line['sni'], 'discord.com');
  assert.deepEqual(line['headers'], { host: ['discord.com'] });
  assert.equal(line['reason'], "SNI doesn't match the tunnel");
});

test(
  'refuses a request line naming another site, though Host is the CONNECT host, and logs it',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteRequestsBefore = siteRequests.length;

    // A site that reads the URL over Host would answer as discord.com.
    const { head, body } = await requestThroughProxy(
      port,
      'GET https://discord.com/ HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n',
    );

    assert.match(head, /^HTTP\/1\.1 403 /);
    assert.equal(body, 'ltd-egress: request line must be a plain path\n');
    assert.equal(siteRequests.length, siteRequestsBefore);
    const line = await logLine(lines, 'request refused', t.signal);
    assert.equal(line['host'], 'registry.npmjs.org');
    assert.equal(line['path'], 'https://discord.com/');
    assert.deepEqual(line['headers'], { host: ['registry.npmjs.org'] });
    assert.equal(line['status'], 403);
    assert.equal(line['reason'], 'request line must be a plain path');
  },
);

test('refuses a request without a Host header, and logs it', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const siteRequestsBefore = siteRequests.length;

  const { head, body } = await requestThroughProxy(port, 'GET /lodash HTTP/1.1\r\n\r\n');

  assert.match(head, /^HTTP\/1\.1 403 /);
  assert.equal(body, 'ltd-egress: needs exactly one Host header\n');
  assert.equal(siteRequests.length, siteRequestsBefore);
  const line = await logLine(lines, 'request refused', t.signal);
  assert.deepEqual(line['headers'], {});
  assert.equal(line['reason'], 'needs exactly one Host header');
});

test('refuses an upgrade, and logs it', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const siteRequestsBefore = siteRequests.length;

  const { head, body } = await requestThroughProxy(
    port,
    'GET / HTTP/1.1\r\nHost: registry.npmjs.org\r\nUpgrade: websocket\r\n' +
      'Connection: Upgrade\r\n\r\n',
  );

  assert.match(head, /^HTTP\/1\.1 403 /);
  assert.equal(body, 'ltd-egress: upgrades not allowed\n');
  assert.equal(siteRequests.length, siteRequestsBefore);
  const line = await logLine(lines, 'request refused', t.signal);
  assert.equal(line['reason'], 'upgrades not allowed');
});

test(
  'refuses a GET or HEAD with a body once it has arrived, reaches no site, and logs it',
  { timeout: 5000 },
  async (t) => {
    const siteRequestsBefore = siteRequests.length;
    // A request no rule allows, which a site reading the body as the next request would get.
    const smuggled =
      'PUT /some-package HTTP/1.1\r\nHost: registry.npmjs.org\r\nContent-Length: 0\r\n\r\n';
    const chunked = `${Buffer.byteLength(smuggled).toString(16)}\r\n${smuggled}\r\n0\r\n\r\n`;
    const head = (method: string) =>
      `${method} /lodash HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n`;

    for (const [name, request] of [
      ['a chunked GET', `${head('GET')}Transfer-Encoding: chunked\r\n\r\n${chunked}`],
      ['a chunked HEAD', `${head('HEAD')}Transfer-Encoding: chunked\r\n\r\n${chunked}`],
      [
        'a GET with a length',
        `${head('GET')}Content-Length: ${Buffer.byteLength(smuggled)}\r\n\r\n${smuggled}`,
      ],
    ] as const) {
      const { port, lines } = await startProxy(t);

      const { head: answer } = await requestThroughProxy(port, request);

      assert.match(answer, /^HTTP\/1\.1 403 /, name);
      const line = await logLine(lines, 'request refused', t.signal);
      assert.equal(line['reason'], "GET and HEAD can't have a body", name);
      assert.equal((line['body'] as Record<string, unknown>)['text'], smuggled, name);
    }
    assert.equal(siteRequests.length, siteRequestsBefore);
  },
);

test(
  'refuses an npm publish once its body has arrived, reaches no site, and logs it',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteRequestsBefore = siteRequests.length;
    const size = 1024 * 1024;

    const { head, body } = await requestThroughProxy(
      port,
      'PUT /some-package HTTP/1.1\r\nHost: registry.npmjs.org\r\n' +
        `Content-Type: application/json\r\nContent-Length: ${size}\r\n\r\n${'x'.repeat(size)}`,
    );

    assert.match(head, /^HTTP\/1\.1 403 /);
    assert.equal(body, 'ltd-egress: method or path not allowed\n');
    assert.equal(siteRequests.length, siteRequestsBefore);
    const line = await logLine(lines, 'request refused', t.signal);
    assert.equal(line['host'], 'registry.npmjs.org');
    assert.equal(line['method'], 'PUT');
    assert.equal(line['path'], '/some-package');
    assert.equal(line['status'], 403);
    assert.equal(line['reason'], 'method or path not allowed');
  },
);

test(
  'logs that the client left when it leaves before its refused body has arrived',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const tunnel = await openTunnel(port);
    tunnel.on('error', () => {});
    tunnel.resume();

    // Ten bytes of the hundred promised, then the client ends its side.
    tunnel.end(
      'PUT /some-package HTTP/1.1\r\nHost: registry.npmjs.org\r\nContent-Length: 100\r\n\r\n' +
        'x'.repeat(10),
    );

    const line = await logLine(lines, 'request refused', t.signal);
    assert.equal(line['status'], undefined);
    assert.equal(line['reason'], 'method or path not allowed');
    assert.equal(line['error'], 'the client left');
    assert.equal((line['body'] as Record<string, unknown>)['size'], 10);
  },
);

test('refuses a CONNECT inside a tunnel, and logs it', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const siteRequestsBefore = siteRequests.length;

  const { head, body } = await requestThroughProxy(port, connectTo('discord.com:443'));

  assert.match(head, /^HTTP\/1\.1 403 /);
  assert.equal(body, 'ltd-egress: CONNECT not allowed in a tunnel\n');
  assert.equal(siteRequests.length, siteRequestsBefore);
  const line = await logLine(lines, 'request refused', t.signal);
  assert.equal(line['level'], 40);
  assert.equal(line['host'], 'registry.npmjs.org');
  assert.equal(line['sni'], 'registry.npmjs.org');
  assert.equal(line['method'], 'CONNECT');
  assert.equal(line['path'], 'discord.com:443');
  assert.deepEqual(line['headers'], { host: ['discord.com:443'] });
  assert.equal(line['body'], undefined);
  assert.equal(line['status'], 403);
  assert.equal(line['reason'], 'CONNECT not allowed in a tunnel');
});

test("answers 502 when the site can't be reached, and logs why", { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  redirectPort = await closedPort();

  const { head, body } = await requestThroughProxy(
    port,
    'GET /lodash HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n',
  );

  assert.match(head, /^HTTP\/1\.1 502 /);
  assert.equal(body, 'ltd-egress: could not reach the site\n');
  const line = await logLine(lines, 'request failed', t.signal);
  assert.equal(line['level'], 40);
  assert.equal(line['status'], 502);
  assert.equal(line['responseBytes'], 0);
  assert.match(String(line['error']), /ECONNREFUSED/);
});

test(
  "answers 502 when the site's certificate isn't from a trusted CA",
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    trustedSiteCa = undefined;

    const { head } = await requestThroughProxy(
      port,
      'GET /lodash HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n',
    );

    assert.match(head, /^HTTP\/1\.1 502 /);
    const line = await logLine(lines, 'request failed', t.signal);
    assert.match(String(line['error']), /certificate/);
  },
);

test(
  'logs that the client left when it leaves before the site answers',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const tunnel = await openTunnel(port);
    const siteRequestsBefore = siteRequests.length;

    tunnel.write('GET /never-answers HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
    while (siteRequests.length === siteRequestsBefore) {
      await setImmediate(undefined, { signal: t.signal });
    }
    tunnel.destroy();

    const line = await logLine(lines, 'request failed', t.signal);
    assert.equal(line['status'], undefined);
    assert.equal(line['error'], 'the client left');
  },
);

test('logs that the client left when it leaves mid-response', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const tunnel = await openTunnel(port);

  tunnel.write('GET /never-finishes HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
  await once(tunnel, 'data');
  tunnel.destroy();

  const line = await logLine(lines, 'request failed', t.signal);
  assert.equal(line['status'], 200);
  assert.equal(line['error'], 'the client left');
});

test(
  "logs the site's error, not the client's, when the site cuts off its response",
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const tunnel = await openTunnel(port);
    // The proxy cuts the client's response off too.
    tunnel.on('error', () => {});

    tunnel.write('GET /cuts-off HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');

    const line = await logLine(lines, 'request failed', t.signal);
    assert.equal(line['status'], 200);
    assert.equal(line['error'], 'aborted');
    tunnel.destroy();
  },
);

test(
  'answers 502 when the site sends nothing for too long, and logs why',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t, { timeouts: { siteIdleTimeoutMs: 100 } });

    const { head, body } = await requestThroughProxy(
      port,
      'GET /never-answers HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n',
    );

    assert.match(head, /^HTTP\/1\.1 502 /);
    assert.equal(body, 'ltd-egress: could not reach the site\n');
    const line = await logLine(lines, 'request failed', t.signal);
    assert.equal(line['status'], 502);
    assert.equal(line['error'], 'the connection to the site was idle for 0.1 s');
  },
);

test(
  'cuts off a response the site stops sending for too long, and logs why',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t, { timeouts: { siteIdleTimeoutMs: 100 } });
    const tunnel = await openTunnel(port);

    tunnel.write('GET /never-finishes HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
    await untilClosed(tunnel);

    const line = await logLine(lines, 'request failed', t.signal);
    assert.equal(line['status'], 200);
    assert.equal(line['responseBytes'], 'first chunk'.length);
    assert.equal(line['error'], 'the connection to the site was idle for 0.1 s');
  },
);

test(
  'closes a tunnel whose TLS handshake takes too long, and logs why',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t, { timeouts: { handshakeTimeoutMs: 100 } });
    const client = connect(port, '127.0.0.1');
    client.write(connectTo(allowedTarget));
    assert.match(await readHead(client), /^HTTP\/1\.1 200 /);

    // No handshake follows.
    await untilClosed(client);

    const line = await logLine(lines, 'tunnel failed', t.signal);
    assert.equal(line['connect'], allowedTarget);
    assert.equal(line['status'], 200);
    assert.equal(line['error'], 'TLS handshake took over 0.1 s');
  },
);

test(
  'runs the request head limit only once the TLS handshake has ended',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t, {
      timeouts: { handshakeTimeoutMs: 300, requestHeadTimeoutMs: 100 },
    });
    const client = connect(port, '127.0.0.1');
    client.write(connectTo(allowedTarget));
    assert.match(await readHead(client), /^HTTP\/1\.1 200 /);

    // No handshake follows.
    await untilClosed(client);

    const line = await logLine(lines, 'tunnel failed', t.signal);
    assert.equal(line['error'], 'TLS handshake took over 0.3 s');
  },
);

test('closes a tunnel idle for too long, and logs why', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t, { timeouts: { tunnelIdleTimeoutMs: 100 } });
  const tunnel = await openTunnel(port);

  // No request follows.
  await untilClosed(tunnel);

  const line = await logLine(lines, 'tunnel failed', t.signal);
  assert.equal(line['connect'], allowedTarget);
  assert.equal(line['status'], 200);
  assert.equal(line['error'], 'tunnel idle for 0.1 s');
});

test(
  'closes a tunnel whose request head takes too long, though bytes keep arriving, and logs why',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t, { timeouts: { requestHeadTimeoutMs: 300 } });
    const tunnel = await openTunnel(port);

    // One byte every 50 ms, which never ends the head.
    tunnel.write('GET / HTTP/1.1\r\nX-Slow: ');
    const trickle = setInterval(() => tunnel.write('a'), 50);
    t.after(() => {
      clearInterval(trickle);
      tunnel.destroy();
    });
    await untilClosed(tunnel);

    const line = await logLine(lines, 'tunnel failed', t.signal);
    assert.equal(line['error'], 'no request head within 0.3 s');
    assert.equal(line['requests'], 0);
  },
);

test(
  'runs the request head limit only while the tunnel waits for a request',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t, { timeouts: { requestHeadTimeoutMs: 200 } });
    const tunnel = await openTunnel(port);

    // The site answers after the limit, and the request still completes.
    tunnel.write('GET /answers-late HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
    await logLine(lines, 'request completed', t.signal);
    // The limit starts again once the response has ended.
    tunnel.write('GET / HTTP/1.1\r\nX-Slow: ');
    const trickle = setInterval(() => tunnel.write('a'), 50);
    t.after(() => {
      clearInterval(trickle);
      tunnel.destroy();
    });
    await untilClosed(tunnel);

    const line = await logLine(lines, 'tunnel failed', t.signal);
    assert.equal(line['error'], 'no request head within 0.2 s');
    assert.equal(line['requests'], 1);
  },
);

test('closes on a same-chunk pipeline without queuing refusals', { timeout: 5000 }, async (t) => {
  const { port, lines, proxy } = await startProxy(t, { maxConnections: 1 });
  const before = siteRequests.length;
  const tunnel = await openTunnel(port);
  t.after(() => tunnel.destroy());
  const closed = untilClosed(tunnel);
  // The CONNECT at the end gets no line either.
  tunnel.write(
    'GET /never-answers HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n'.repeat(50) +
      connectTo('discord.com:443'),
  );
  await closed;

  const refusal = await logLine(lines, 'request refused', t.signal);
  assert.equal(refusal['reason'], 'another request is in progress');
  assert.equal(refusal['status'], undefined);
  assert.equal(refusal['body'], undefined);
  const ending = await logLine(lines, 'tunnel failed', t.signal);
  assert.equal(ending['error'], 'another request is in progress');
  assert.equal(ending['requests'], 2);
  await logLine(lines, 'request failed', t.signal);
  assert.equal(lines.filter((line) => line['msg'] === 'request refused').length, 1);
  assert.equal(siteRequests.length - before, 1);
  assert.equal(await openConnections(proxy), 0);
  await assertStillServing(port);
});

test(
  'forwards only the first of 50 requests while the site holds its response',
  { timeout: 5000 },
  async (t) => {
    const responses: ServerResponse[] = [];
    await startControlledSite(t, (_req, res) => {
      responses.push(res);
    });
    const { port, lines } = await startProxy(t);
    const tunnel = await openTunnel(port);
    t.after(() => tunnel.destroy());
    tunnel.write('GET /first HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
    while (responses.length === 0) {
      await setImmediate(undefined, { signal: t.signal });
    }
    const closed = untilClosed(tunnel);
    tunnel.write('GET /overlap HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n'.repeat(49));
    await closed;
    assert.equal(responses.length, 1);
    await logLine(lines, 'request failed', t.signal);
  },
);

test(
  'closes immediately on a stalled overlapping upload during a streaming response',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const tunnel = await openTunnel(port);
    t.after(() => tunnel.destroy());
    tunnel.write('GET /never-finishes HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
    assert.match(await readHead(tunnel), /^HTTP\/1\.1 200 /);
    let remaining = '';
    tunnel.on('data', (chunk: Buffer) => {
      remaining += chunk.toString();
    });
    const closed = untilClosed(tunnel);
    tunnel.write(
      'POST /upload HTTP/1.1\r\nHost: registry.npmjs.org\r\nContent-Length: 1000000\r\n\r\nx',
    );
    await closed;
    const refusal = await logLine(lines, 'request refused', t.signal);
    assert.equal(refusal['reason'], 'another request is in progress');
    assert.equal(refusal['status'], undefined);
    assert.doesNotMatch(remaining, /HTTP\/1\.1/);
    await logLine(lines, 'request failed', t.signal);
  },
);

test(
  'closes without answering a CONNECT sent during a streaming response',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const tunnel = await openTunnel(port);
    t.after(() => tunnel.destroy());
    tunnel.write('GET /never-finishes HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
    assert.match(await readHead(tunnel), /^HTTP\/1\.1 200 /);
    let remaining = '';
    tunnel.on('data', (chunk: Buffer) => {
      remaining += chunk.toString();
    });
    const closed = untilClosed(tunnel);
    tunnel.write(connectTo('discord.com:443'));
    await closed;
    const refusal = await logLine(lines, 'request refused', t.signal);
    assert.equal(refusal['method'], 'CONNECT');
    assert.equal(refusal['reason'], 'another request is in progress');
    assert.equal(refusal['status'], undefined);
    assert.doesNotMatch(remaining, /HTTP\/1\.1/);
    const ending = await logLine(lines, 'tunnel failed', t.signal);
    assert.equal(ending['error'], 'another request is in progress');
    assert.equal(ending['requests'], 2);
  },
);

test(
  'holds admission after an early response until the upload arrives, then permits reuse',
  { timeout: 5000 },
  async (t) => {
    await startControlledSite(t, (req, res) => {
      req.resume();
      res.writeHead(200, { 'Content-Length': 0 });
      res.end();
    });
    const { port, lines } = await startProxy(t, { timeouts: { requestHeadTimeoutMs: 100 } });
    const tunnel = await openTunnel(port, 'github.com');
    t.after(() => tunnel.destroy());
    tunnel.write(`${gitPost} HTTP/1.1\r\nHost: github.com\r\nContent-Length: 2\r\n\r\nx`);
    assert.match(await readHead(tunnel), /^HTTP\/1\.1 200 /);
    await delay(200, undefined, { signal: t.signal });
    assert.equal(tunnel.destroyed, false);
    tunnel.write('y');
    await delay(20, undefined, { signal: t.signal });
    const nextHead = readHead(tunnel);
    tunnel.write(`${gitPost} HTTP/1.1\r\nHost: github.com\r\nContent-Length: 0\r\n\r\n`);
    assert.match(await nextHead, /^HTTP\/1\.1 200 /);
    tunnel.end();
    await logLine(lines, 'tunnel closed', t.signal);
    assert.equal(lines.filter((line) => line['msg'] === 'request completed').length, 2);
  },
);

test(
  'refuses a next request sent with the last upload bytes after an early response',
  { timeout: 5000 },
  async (t) => {
    await startControlledSite(t, (req, res) => {
      req.resume();
      res.writeHead(200, { 'Content-Length': 0 });
      res.end();
    });
    const { port, lines } = await startProxy(t);
    const tunnel = await openTunnel(port, 'github.com');
    t.after(() => tunnel.destroy());
    tunnel.write(`${gitPost} HTTP/1.1\r\nHost: github.com\r\nContent-Length: 2\r\n\r\nx`);
    await readHead(tunnel);
    const closed = untilClosed(tunnel);
    tunnel.write(`y${gitPost} HTTP/1.1\r\nHost: github.com\r\nContent-Length: 0\r\n\r\n`);
    await closed;
    const refusal = await logLine(lines, 'request refused', t.signal);
    assert.equal(refusal['reason'], 'another request is in progress');
  },
);

test('releases a failed tunnel and its connection slot', { timeout: 5000 }, async (t) => {
  const { port, lines, proxy } = await startProxy(t, {
    maxConnections: 1,
    timeouts: { siteIdleTimeoutMs: 100, requestHeadTimeoutMs: 200 },
  });
  const tunnel = await openTunnel(port);
  t.after(() => tunnel.destroy());
  const closed = untilClosed(tunnel);
  tunnel.write('GET /never-answers HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
  await closed;
  const failure = await logLine(lines, 'request failed', t.signal);
  assert.equal(failure['status'], 502);
  const ending = await logLine(lines, 'tunnel closed', t.signal);
  assert.equal(ending['requests'], 1);
  assert.equal(await openConnections(proxy), 0);
  await assertStillServing(port);
});

test(
  'allows concurrent requests to the same domain in separate tunnels',
  { timeout: 5000 },
  async (t) => {
    const responses: ServerResponse[] = [];
    await startControlledSite(t, (_req, res) => {
      responses.push(res);
    });
    const { port, lines } = await startProxy(t, { maxConnections: 2 });
    const first = await openTunnel(port);
    const second = await openTunnel(port);
    t.after(() => {
      first.destroy();
      second.destroy();
    });
    const closed = Promise.all([untilClosed(first), untilClosed(second)]);
    for (const tunnel of [first, second]) {
      tunnel.write('GET /docs HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n\r\n');
    }
    while (responses.length < 2) {
      await setImmediate(undefined, { signal: t.signal });
    }
    for (const res of responses) res.end('docs');
    await closed;
    await logLine(lines, 'request completed', t.signal);
    assert.equal(lines.filter((line) => line['msg'] === 'request refused').length, 0);
  },
);

test(
  'keeps a slow request open past every limit while its body keeps arriving',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t, {
      timeouts: {
        handshakeTimeoutMs: 300,
        tunnelIdleTimeoutMs: 300,
        siteIdleTimeoutMs: 300,
        requestHeadTimeoutMs: 300,
      },
    });
    const size = 20;
    const tunnel = await openTunnel(port, 'github.com');

    // One byte every 50 ms, for a second in all.
    tunnel.write(
      'POST /octocat/Hello-World.git/git-upload-pack HTTP/1.1\r\nHost: github.com\r\n' +
        `Connection: close\r\nContent-Length: ${size}\r\n\r\n`,
    );
    for (let i = 0; i < size; i++) {
      await delay(50, undefined, { signal: t.signal });
      tunnel.write('x');
    }
    let received = '';
    for await (const chunk of tunnel) {
      received += String(chunk);
    }

    assert.match(received, /^HTTP\/1\.1 200 /);
    const line = await logLine(lines, 'request completed', t.signal);
    assert.equal((line['body'] as Record<string, unknown>)['size'], size);
    const tunnelLine = await logLine(lines, 'tunnel closed', t.signal);
    assert.equal(tunnelLine['error'], undefined);
  },
);

test('drops a connection past the cap, and logs it', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t, { maxConnections: 1 });
  const tunnel = await openTunnel(port);

  await untilClosed(connect(port, '127.0.0.1'));

  const line = await logLine(lines, 'connection dropped', t.signal);
  assert.equal(line['level'], 40);
  assert.equal(line['maxConnections'], 1);
  // Once the open tunnel closes, a new one is served.
  tunnel.end();
  await logLine(lines, 'tunnel closed', t.signal);
  await assertStillServing(port);
});

test(
  'answers 403 to a host not on the allowlist, reaches no site, and logs why',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteRequestsBefore = siteRequests.length;

    const answer = await sendToProxy(port, connectTo('discord.com:443'));

    assert.match(answer, /^HTTP\/1\.1 403 /);
    assert.match(answer, /\r\n\r\nltd-egress: host not allowed\n$/);
    const line = await logLine(lines, 'tunnel refused', t.signal);
    assert.equal(line['level'], 40);
    assert.equal(line['connect'], 'discord.com:443');
    assert.equal(line['status'], 403);
    assert.equal(line['reason'], 'host not allowed');
    assert.equal(line['error'], undefined);
    assert.equal(siteRequests.length, siteRequestsBefore);
  },
);

test(
  "closes a refused CONNECT's connection, though the client keeps its side open",
  { timeout: 5000 },
  async (t) => {
    const { port, proxy } = await startProxy(t);
    const client = connect({ port, host: '127.0.0.1', allowHalfOpen: true });
    t.after(() => client.destroy());
    client.resume();

    client.write(connectTo('discord.com:443'));
    await once(client, 'end', { signal: t.signal });

    // The client hasn't closed its side, so only the proxy can have closed the connection.
    while ((await openConnections(proxy)) > 0) {
      await setImmediate(undefined, { signal: t.signal });
    }
  },
);

test("answers 502 when the host can't be resolved, and logs why", { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  lookupAnswer = async () => {
    throw new Error('getaddrinfo ENOTFOUND registry.npmjs.org');
  };

  const answer = await sendToProxy(port, connectTo(allowedTarget));

  assert.match(answer, /^HTTP\/1\.1 502 /);
  assert.match(answer, /\r\n\r\nltd-egress: could not resolve the host\n$/);
  const line = await logLine(lines, 'tunnel failed', t.signal);
  assert.equal(line['connect'], allowedTarget);
  assert.equal(line['status'], 502);
  assert.equal(line['error'], 'getaddrinfo ENOTFOUND registry.npmjs.org');
});

test(
  'logs a tunnel the client resets during the lookup as failed',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const lookupStarted = Promise.withResolvers<void>();
    const lookup = Promise.withResolvers<LookupAddress[]>();
    lookupAnswer = () => {
      lookupStarted.resolve();
      return lookup.promise;
    };

    const client = connect(port, '127.0.0.1');
    client.write(connectTo(allowedTarget));
    await lookupStarted.promise;
    client.resetAndDestroy();
    // The proxy has seen the client leave once it logs the reset.
    await logLine(lines, 'client socket error', t.signal);
    lookup.resolve([{ address: publicAddress, family: 4 }]);

    const line = await logLine(lines, 'tunnel failed', t.signal);
    assert.equal(line['connect'], allowedTarget);
    assert.equal(line['status'], undefined);
    assert.equal(line['error'], 'the client left');
  },
);

test('closes and logs a tunnel the client ends during the lookup', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const lookupStarted = Promise.withResolvers<void>();
  const lookup = Promise.withResolvers<LookupAddress[]>();
  lookupAnswer = () => {
    lookupStarted.resolve();
    return lookup.promise;
  };

  const client = connect(port, '127.0.0.1');
  client.write(connectTo(allowedTarget));
  await lookupStarted.promise;
  client.end();
  // The proxy logs nothing when the client ends its side, so this gives it time to see the end.
  await delay(50, undefined, { signal: t.signal });
  lookup.resolve([{ address: publicAddress, family: 4 }]);

  await once(client, 'close', { signal: t.signal });
  const line = await logLine(lines, 'tunnel failed', t.signal);
  assert.equal(line['connect'], allowedTarget);
  assert.equal(line['status'], undefined);
  assert.equal(line['error'], 'the client left');
});

test('refuses a request that is not a CONNECT, and logs it', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const siteRequestsBefore = siteRequests.length;
  const url = 'http://registry.npmjs.org/lodash';

  const answer = await sendToProxy(port, `GET ${url} HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n`);

  assert.match(answer, /^HTTP\/1\.1 403 /);
  assert.match(answer, /\r\n\r\nltd-egress: only HTTPS is allowed\n$/);
  const line = await logLine(lines, 'request refused', t.signal);
  assert.equal(line['level'], 40);
  assert.equal(line['method'], 'GET');
  assert.equal(line['url'], url);
  assert.equal(line['status'], 403);
  assert.equal(line['reason'], 'only HTTPS is allowed');
  assert.deepEqual(line['headers'], { host: ['registry.npmjs.org'] });
  assert.equal(siteRequests.length, siteRequestsBefore);
});

test('reads TLS bytes sent in the same write as the CONNECT', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const client = connect(port, '127.0.0.1');
  t.after(() => client.destroy());
  // A TLS client whose bytes the test carries to the proxy itself, so that the first of them can
  // go out with the CONNECT.
  const [tlsSide, wireSide] = duplexPair();
  const tunnel = connectTls({
    socket: tlsSide,
    servername: 'registry.npmjs.org',
    ca: proxyCertificates.caCert,
  });
  const [clientHello] = (await once(wireSide, 'data')) as [Buffer];

  client.write(Buffer.concat([Buffer.from(connectTo(allowedTarget)), clientHello]));
  let received = Buffer.alloc(0);
  while (!received.includes('\r\n\r\n')) {
    const [chunk] = (await once(client, 'data')) as [Buffer];
    received = Buffer.concat([received, chunk]);
  }
  const answerEnd = received.indexOf('\r\n\r\n') + 4;
  assert.match(String(received.subarray(0, answerEnd)), /^HTTP\/1\.1 200 /);
  // Whatever followed the answer is the proxy's side of the handshake.
  wireSide.write(received.subarray(answerEnd));
  client.pipe(wireSide);
  wireSide.pipe(client);

  tunnel.write('GET /lodash HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n\r\n');
  let answer = '';
  for await (const chunk of tunnel) {
    answer += String(chunk);
  }

  assert.match(answer, /^HTTP\/1\.1 200 /);
  const line = await logLine(lines, 'tunnel closed', t.signal);
  assert.equal(line['requests'], 1);
});

test('logs a tunnel the client cuts off as failed', { timeout: 5000 }, async (t) => {
  const { port, lines } = await startProxy(t);
  const client = connect(port, '127.0.0.1');
  client.write(connectTo(allowedTarget));
  assert.match(await readHead(client), /^HTTP\/1\.1 200 /);

  // As curl and git on the Mac do during the handshake when they don't trust the proxy's CA.
  client.resetAndDestroy();

  const line = await logLine(lines, 'tunnel failed', t.signal);
  assert.equal(line['connect'], allowedTarget);
  assert.equal(line['status'], 200);
  assert.equal(typeof line['error'], 'string');
  assert.equal(line['requests'], 0);
});

test(
  "logs a tunnel whose Node client refuses the proxy's certificate as one with no requests",
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const client = connect(port, '127.0.0.1');
    client.write(connectTo(allowedTarget));
    assert.match(await readHead(client), /^HTTP\/1\.1 200 /);

    // Trusting only the public roots, as npm does without NODE_EXTRA_CA_CERTS. Node's client
    // finishes the handshake, then checks the certificate and hangs up.
    const tunnel = connectTls({ socket: client, servername: 'registry.npmjs.org' });
    await assert.rejects(once(tunnel, 'secureConnect'), {
      code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    });

    const line = await logLine(lines, 'tunnel closed', t.signal);
    assert.equal(line['status'], 200);
    assert.equal(line['error'], undefined);
    assert.equal(line['requests'], 0);
  },
);

test(
  'closes the connection when the CONNECT check throws, reaches no site, and logs the target',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteRequestsBefore = siteRequests.length;
    throwingCheck = 'connectRefusalReason';

    const answer = await sendToProxy(port, connectTo(allowedTarget));

    assert.equal(answer, '');
    assert.equal(siteRequests.length, siteRequestsBefore);
    const line = await logLine(lines, 'tunnel handler failed', t.signal);
    assert.equal(line['level'], 50);
    assert.equal(line['connect'], allowedTarget);
    assert.equal((line['err'] as Record<string, unknown>)['message'], 'connectRefusalReason threw');
    await assertStillServing(port);
  },
);

test(
  'closes the tunnel when the request check throws, reaches no site, and logs the request',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const siteRequestsBefore = siteRequests.length;
    throwingCheck = 'requestRefusalReason';
    const tunnel = await openTunnel(port);
    // The proxy destroys the tunnel, which can reach the client as a reset.
    tunnel.on('error', () => {});
    let received = '';
    tunnel.on('data', (chunk: Buffer) => {
      received += String(chunk);
    });

    tunnel.write('GET /lodash?x=1 HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n');
    await once(tunnel, 'close', { signal: t.signal });

    assert.equal(received, '');
    assert.equal(siteRequests.length, siteRequestsBefore);
    const line = await logLine(lines, 'request handler failed', t.signal);
    assert.equal(line['level'], 50);
    assert.equal(line['host'], 'registry.npmjs.org');
    assert.equal(line['method'], 'GET');
    assert.equal(line['path'], '/lodash?x=1');
    assert.equal((line['err'] as Record<string, unknown>)['message'], 'requestRefusalReason threw');
    await assertStillServing(port);
  },
);

// Each framing test sends a POST whose host and path the policy allows.
const gitPost = 'POST /octocat/Hello-World.git/git-upload-pack';
const chunkedBody = '4\r\nabcd\r\n0\r\n\r\n';

// The first is the best-known smuggling shape. The proxy's own code relies on Node's parser for the
// other cases: buildSiteRequestOptions sends the one length Node read, as a number, under the
// header names Node parsed.
test(
  "answers Node's 400 to framing two parsers could read differently, reaches no site, and logs the tunnel as failed",
  { timeout: 5000 },
  async (t) => {
    const siteRequestsBefore = siteRequests.length;
    const head = `${gitPost} HTTP/1.1\r\nHost: github.com\r\n`;

    for (const [name, request] of [
      [
        'Content-Length with Transfer-Encoding',
        `${head}Content-Length: 4\r\nTransfer-Encoding: chunked\r\n\r\n${chunkedBody}`,
      ],
      [
        'two different Content-Length headers',
        `${head}Content-Length: 4\r\nContent-Length: 2\r\n\r\nabcd`,
      ],
      ['a hex Content-Length', `${head}Content-Length: 0x4\r\n\r\nabcd`],
      ['a space before the colon', `${head}Transfer-Encoding : chunked\r\n\r\n${chunkedBody}`],
      ['repeated chunked', `${head}Transfer-Encoding: chunked, chunked\r\n\r\n${chunkedBody}`],
      ['chunked not final', `${head}Transfer-Encoding: chunked, gzip\r\n\r\n${chunkedBody}`],
    ] as const) {
      const { port, lines } = await startProxy(t);

      const { head: answer } = await requestThroughProxy(port, request, 'github.com');

      assert.match(answer, /^HTTP\/1\.1 400 /, name);
      // Node answers before the proxy has a request, so only the tunnel has a record.
      const tunnel = await logLine(lines, 'tunnel failed', t.signal);
      assert.match(String(tunnel['error']), /^Parse Error: /, name);
      assert.equal(tunnel['requests'], 0, name);
      assert.equal(
        lines.filter((line) => String(line['msg']).startsWith('request')).length,
        0,
        name,
      );
    }
    assert.equal(siteRequests.length, siteRequestsBefore);
  },
);

test(
  "answers Node's 400 to a body it can't read, and the site never gets the request whole",
  { timeout: 5000 },
  async (t) => {
    const head = `${gitPost} HTTP/1.1\r\nHost: github.com\r\n`;
    let wholeRequestsAtSite = 0;
    const countWholeRequests = (req: IncomingMessage) => {
      req.on('end', () => {
        wholeRequestsAtSite += 1;
      });
    };
    site.on('request', countWholeRequests);
    t.after(() => site.off('request', countWholeRequests));

    for (const [name, request] of [
      ["a coding that isn't chunked", `${head}Transfer-Encoding: gzip\r\n\r\n${chunkedBody}`],
      ['an unknown coding', `${head}Transfer-Encoding: xchunked\r\n\r\n${chunkedBody}`],
      ['chunked parameters', `${head}Transfer-Encoding: chunked;foo=bar\r\n\r\n${chunkedBody}`],
      ['trailing tab', `${head}Transfer-Encoding: chunked \t\r\n\r\n${chunkedBody}`],
      [
        'a stray character in a chunk size',
        `${head}Transfer-Encoding: chunked\r\n\r\n4\r\nabcd\r\n4 x\r\nefgh\r\n0\r\n\r\n`,
      ],
      [
        'a chunk line ending in a bare LF',
        `${head}Transfer-Encoding: chunked\r\n\r\n4\r\nabcd\r\n4\nefgh\r\n0\r\n\r\n`,
      ],
    ] as const) {
      const { port, lines } = await startProxy(t);

      const { head: answer } = await requestThroughProxy(port, request, 'github.com');

      assert.match(answer, /^HTTP\/1\.1 400 /, name);
      // Node finds the fault once the proxy has the request, so the request has a record too.
      const tunnel = await logLine(lines, 'tunnel failed', t.signal);
      assert.match(String(tunnel['error']), /^Parse Error: /, name);
      const message = [
        "a coding that isn't chunked",
        'an unknown coding',
        'chunked parameters',
      ].includes(name)
        ? 'request refused'
        : 'request failed';
      const record = await logLine(lines, message, t.signal);
      assert.equal(record['path'], '/octocat/Hello-World.git/git-upload-pack', name);
    }
    assert.equal(wholeRequestsAtSite, 0);
  },
);

test(
  'sends a chunked body with framing of its own, in lowercase, without chunk extensions',
  { timeout: 5000 },
  async (t) => {
    const { port } = await startProxy(t);
    const head = `${gitPost} HTTP/1.1\r\nHost: github.com\r\nConnection: close\r\n`;

    for (const [name, request] of [
      ['ordinary chunked', `${head}Transfer-Encoding: chunked\r\n\r\n${chunkedBody}`],
      ['mixed case', `${head}Transfer-Encoding: ChUnKeD\r\n\r\n${chunkedBody}`],
      ['chunked in capitals', `${head}Transfer-Encoding: CHUNKED\r\n\r\n${chunkedBody}`],
      [
        'chunked on HTTP/1.0',
        `${gitPost} HTTP/1.0\r\nHost: github.com\r\nTransfer-Encoding: chunked\r\n\r\n${chunkedBody}`,
      ],
      [
        'a chunk extension',
        `${head}Transfer-Encoding: chunked\r\n\r\n4;ext=1\r\nabcd\r\n0\r\n\r\n`,
      ],
    ] as const) {
      const { head: answer, body } = await requestThroughProxy(port, request, 'github.com');

      assert.match(answer, /^HTTP\/1\.1 200 /, name);
      const echo = JSON.parse(body) as Record<string, unknown>;
      const headers = echo['headers'] as Record<string, unknown>;
      assert.equal(headers['transfer-encoding'], 'chunked', name);
      assert.equal(echo['bodyBytes'], 4, name);
      assert.equal(echo['bodyBase64'], Buffer.from('abcd').toString('base64'), name);
    }
  },
);

test(
  'refuses unsupported transfer codings without opening a site request',
  { timeout: 5000 },
  async (t) => {
    const { port, lines } = await startProxy(t);
    const before = siteRequests.length;
    const compressed = gzipSync(Buffer.from('abcd'));
    for (const codingHeaders of [
      'Transfer-Encoding: gzip, chunked',
      'Transfer-Encoding: GZIP, ChUnKeD',
      'Transfer-Encoding: deflate, chunked',
      'Transfer-Encoding: compress, chunked',
      'Transfer-Encoding: identity, chunked',
      'Transfer-Encoding: custom, chunked',
      'Transfer-Encoding: gzip, deflate, chunked',
      'Transfer-Encoding: gzip\r\nTransfer-Encoding: chunked',
    ]) {
      const request = Buffer.concat([
        Buffer.from(
          `${gitPost} HTTP/1.1\r\nHost: github.com\r\nConnection: close\r\n${codingHeaders}\r\n\r\n${compressed.length.toString(16)}\r\n`,
        ),
        compressed,
        Buffer.from('\r\n0\r\n\r\n'),
      ]);
      const { head, body } = await requestThroughProxy(port, request, 'github.com');
      assert.match(head, /^HTTP\/1\.1 501 /, codingHeaders);
      assert.match(head, /\r\nconnection: close/i, codingHeaders);
      assert.equal(body, 'ltd-egress: unsupported transfer coding\n', codingHeaders);
      assert.equal(siteRequests.length, before, codingHeaders);
    }
    const record = await logLine(lines, 'request refused', t.signal);
    assert.equal(record['status'], 501);
    assert.equal(record['reason'], 'unsupported transfer coding');
  },
);

test(
  'preserves gzip content encoding and its exact bytes with either framing',
  { timeout: 5000 },
  async (t) => {
    const { port } = await startProxy(t);
    const compressed = gzipSync(Buffer.from('abcd'));
    for (const chunked of [false, true]) {
      const framing = chunked
        ? 'Transfer-Encoding: chunked'
        : `Content-Length: ${compressed.length}`;
      const request = Buffer.concat([
        Buffer.from(
          `${gitPost} HTTP/1.1\r\nHost: github.com\r\nConnection: close\r\nContent-Encoding: gzip\r\n${framing}\r\n\r\n`,
        ),
        ...(chunked ? [Buffer.from(`${compressed.length.toString(16)}\r\n`)] : []),
        compressed,
        ...(chunked ? [Buffer.from('\r\n0\r\n\r\n')] : []),
      ]);
      const { head, body } = await requestThroughProxy(port, request, 'github.com');
      assert.match(head, /^HTTP\/1\.1 200 /);
      const echo = JSON.parse(body) as Record<string, unknown>;
      const headers = echo['headers'] as Record<string, unknown>;
      assert.equal(headers['content-encoding'], 'gzip');
      assert.equal(headers['transfer-encoding'], chunked ? 'chunked' : undefined);
      assert.equal(headers['content-length'], chunked ? undefined : String(compressed.length));
      assert.equal(echo['bodyBase64'], compressed.toString('base64'));
    }
  },
);

test(
  'sends a Content-Length with leading zeros as the number Node read',
  { timeout: 5000 },
  async (t) => {
    const { port } = await startProxy(t);

    // A parser that read 010 as octal would take 8 bytes and the last 2 as another request.
    const { head, body } = await requestThroughProxy(
      port,
      `${gitPost} HTTP/1.1\r\nHost: github.com\r\nConnection: close\r\nContent-Length: 010\r\n\r\n` +
        'abcdefghij',
      'github.com',
    );

    assert.match(head, /^HTTP\/1\.1 200 /);
    const echo = JSON.parse(body) as Record<string, unknown>;
    const headers = echo['headers'] as Record<string, unknown>;
    assert.equal(headers['content-length'], '10');
    assert.equal(echo['bodyBytes'], 10);
  },
);

// A site whose responses the test controls, with all sockets closed on cleanup.
async function startControlledSite(
  t: TestContext,
  handler: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<void> {
  const controlled = https.createServer(
    { cert: siteCertificates.leafCert, key: siteCertificates.leafKey },
    handler,
  );
  const sockets = new Set<Duplex>();
  controlled.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    controlled.close();
  });
  controlled.listen(0, '127.0.0.1');
  await once(controlled, 'listening');
  redirectPort = (controlled.address() as AddressInfo).port;
}

// A proxy with its own log, so each test sees only its own lines. Its limits are the defaults
// unless a test sets its own.
async function startProxy(
  t: TestContext,
  limits: { maxConnections?: number; timeouts?: Partial<Timeouts> } = {},
): Promise<{ port: number; lines: Record<string, unknown>[]; proxy: Server }> {
  const lines: Record<string, unknown>[] = [];
  // The logger writes each line as one chunk.
  const collector = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
      callback();
    },
  });
  const logger = new StreamLogger({
    destinations: [{ stream: collector, level: 'trace', format: formatJsonLine }],
    maxQueuedBytes: 16 * 1024 * 1024,
    sanitizeFields: (fields) => redactKeys({ fields, keys: credentialHeaders }),
  });
  const proxy = buildProxyServer({
    logger,
    leafCert: proxyCertificates.leafCert,
    leafKey: proxyCertificates.leafKey,
    maxConnections: limits.maxConnections ?? 256,
    timeouts: {
      handshakeTimeoutMs: 10_000,
      tunnelIdleTimeoutMs: 600_000,
      siteIdleTimeoutMs: 120_000,
      requestHeadTimeoutMs: 60_000,
      ...limits.timeouts,
    },
    allowlist: exampleAllowlist,
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  t.after(() => {
    proxy.closeAllConnections();
    proxy.close();
  });
  return { port: (proxy.address() as AddressInfo).port, lines, proxy };
}

// Waits for the line: a tunnel logs once both sides have closed, after the client may be done.
// The signal ends the loop if the test times out, which node:test can't do itself.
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

// How many connections the proxy holds open, tunnels included.
function openConnections(proxy: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    proxy.getConnections((error, count) => {
      if (error === null) {
        resolve(count);
      } else {
        reject(error);
      }
    });
  });
}

// After a failure, a new tunnel still gets its request through.
async function assertStillServing(port: number): Promise<void> {
  throwingCheck = undefined;
  const { head } = await requestThroughProxy(
    port,
    'GET / HTTP/1.1\r\nHost: registry.npmjs.org\r\nConnection: close\r\n\r\n',
  );
  assert.match(head, /^HTTP\/1\.1 200 /);
}

function connectTo(target: string): string {
  return `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`;
}

// Sends bytes to the proxy and returns all it answers, until it closes the connection.
async function sendToProxy(port: number, request: string): Promise<string> {
  const client = connect(port, '127.0.0.1');
  client.write(request);
  let received = '';
  for await (const chunk of client) {
    received += String(chunk);
  }
  return received;
}

// Opens a tunnel to host through the proxy, sending servername as the SNI. It trusts the proxy's CA
// but skips the check of the certificate's names, as `openssl s_client` does, so a test can send a
// name the certificate doesn't have. issueCertificates.test.ts checks the names.
async function openTunnel(
  port: number,
  host = 'registry.npmjs.org',
  servername = host,
): Promise<TLSSocket> {
  const client = connect(port, '127.0.0.1');
  client.write(connectTo(`${host}:443`));
  assert.match(await readHead(client), /^HTTP\/1\.1 200 /);

  const tunnel = connectTls({
    socket: client,
    servername,
    ca: proxyCertificates.caCert,
    checkServerIdentity: () => undefined,
  });
  await once(tunnel, 'secureConnect');
  return tunnel;
}

// Sends one raw request in a new tunnel. Returns the response's head and body, read until the proxy
// closes the tunnel, so the request should ask for that.
async function requestThroughProxy(
  port: number,
  request: string | Buffer,
  host?: string,
  servername?: string,
): Promise<{ head: string; body: string }> {
  const tunnel = await openTunnel(port, host, servername);
  tunnel.write(request);
  let received = '';
  for await (const chunk of tunnel) {
    received += String(chunk);
  }
  const headEnd = received.indexOf('\r\n\r\n');
  return { head: received.slice(0, headEnd), body: received.slice(headEnd + 4) };
}

// Waits for the proxy to close the connection, which can reach the client as a reset. events.once
// would reject on the reset's 'error'. A socket closes only once what it received has been read,
// so this discards it.
async function untilClosed(socket: Socket): Promise<void> {
  socket.on('error', () => {});
  socket.resume();
  await new Promise((resolve) => socket.once('close', resolve));
}

// Reads the proxy's answer to a CONNECT, which ends the plain part of the conversation.
async function readHead(client: Socket): Promise<string> {
  let received = '';
  while (!received.includes('\r\n\r\n')) {
    const [chunk] = (await once(client, 'data')) as [Buffer];
    received += String(chunk);
  }
  return received;
}

// The local site. Four paths are slow or misbehave on purpose; any other gets an echo.
function answerSiteRequest(req: IncomingMessage, res: ServerResponse): void {
  if (req.url === '/never-answers') {
    return;
  }
  if (req.url === '/answers-late') {
    setTimeout(() => echoRequest(req, res), 400);
    return;
  }
  if (req.url === '/never-finishes') {
    res.writeHead(200);
    res.write('first chunk');
    return;
  }
  if (req.url === '/cuts-off') {
    res.writeHead(200);
    res.write('first chunk', () => {
      req.socket.destroy();
    });
    return;
  }
  echoRequest(req, res);
}

// Answers with what it received, as JSON.
function echoRequest(req: IncomingMessage, res: ServerResponse): void {
  let bodyBytes = 0;
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => {
    bodyBytes += chunk.length;
    chunks.push(chunk);
  });
  req.on('end', () => {
    const body = JSON.stringify({
      method: req.method,
      url: req.url,
      servername: (req.socket as TLSSocket).servername,
      host: req.headers.host,
      headers: req.headers,
      bodyBytes,
      bodyBase64: Buffer.concat(chunks).toString('base64'),
    });
    res.writeHead(200, {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(body),
      connection: 'keep-alive, x-site-hop',
      'x-site-hop': '1',
      'x-site-kept': '1',
    });
    res.end(body);
  });
}

async function closedPort(): Promise<number> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}
