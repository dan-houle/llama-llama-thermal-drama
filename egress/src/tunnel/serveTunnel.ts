import { createServer, type IncomingMessage } from 'node:http';
import { Agent } from 'node:https';
import type { Socket } from 'node:net';
import { finished } from 'node:stream/promises';
import { TLSSocket, type SecureContext } from 'node:tls';
import type { Logger } from 'pino';
import { logTunnelOutcome } from '../log/logTunnelOutcome.ts';
import { addressRefusal } from '../policy/addressRefusal.ts';
import { connectRefusal } from '../policy/connectRefusal.ts';
import { refuseConnectInTunnel } from '../request/refuseConnectInTunnel.ts';
import { serveRequest } from '../request/serveRequest.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { endWithStatus } from './endWithStatus.ts';
import { lookupAddresses } from './lookupAddresses.ts';
import { parseConnectTarget } from './parseConnectTarget.ts';
import type { Timeouts } from './types/Timeouts.ts';

// Answers a CONNECT once its host and the host's addresses pass, then decrypts the tunnel with the
// proxy's own certificate and serves each request in it. Logs the tunnel once it has closed.
export async function serveTunnel(
  req: IncomingMessage,
  clientSocket: Socket,
  head: Buffer,
  secureContext: SecureContext,
  timeouts: Timeouts,
  logger: Logger,
): Promise<void> {
  const startedAt = performance.now();
  const connect = req.url ?? '';

  // Node's HTTP server hands over the socket without an 'error' listener, and an 'error' nobody
  // listens for crashes the process.
  clientSocket.on('error', (err: Error) => {
    logger.trace({ connect, err }, 'client socket error');
  });

  const target = parseConnectTarget(connect);
  if (target === null) {
    endWithStatus(clientSocket, 400, 'CONNECT target must be host:port');
    logTunnelOutcome(logger, {
      result: 'failed',
      connect,
      status: 400,
      durationMs: millisecondsSince(startedAt),
      requests: 0,
      reason: undefined,
      error: 'CONNECT target must be host:port',
    });
    return;
  }

  // Before the lookup, so a refused name never reaches a DNS resolver.
  const refusal = connectRefusal(target);
  if (refusal !== null) {
    endWithStatus(clientSocket, 403, refusal);
    logTunnelOutcome(logger, {
      result: 'refused',
      connect,
      status: 403,
      durationMs: millisecondsSince(startedAt),
      requests: 0,
      reason: refusal,
      error: undefined,
    });
    return;
  }

  // Once per tunnel: every request in it goes to the first address.
  let addresses: [string, ...string[]];
  try {
    addresses = await lookupAddresses(target.host);
  } catch (error) {
    endWithStatus(clientSocket, 502, 'could not resolve the host');
    logTunnelOutcome(logger, {
      result: 'failed',
      connect,
      status: 502,
      durationMs: millisecondsSince(startedAt),
      requests: 0,
      reason: undefined,
      error: errorMessage(error),
    });
    return;
  }

  const lookupRefusal = addressRefusal(addresses);
  if (lookupRefusal !== null) {
    endWithStatus(clientSocket, 403, lookupRefusal);
    logTunnelOutcome(logger, {
      result: 'refused',
      connect,
      status: 403,
      durationMs: millisecondsSince(startedAt),
      requests: 0,
      reason: lookupRefusal,
      error: undefined,
    });
    return;
  }
  const [address] = addresses;

  // The client may have reset or ended its socket during the lookup. A TLS socket over it would
  // never learn that, so the tunnel would stay open and never be logged.
  if (clientSocket.destroyed || clientSocket.readableEnded) {
    clientSocket.destroy();
    logTunnelOutcome(logger, {
      result: 'failed',
      connect,
      status: undefined,
      durationMs: millisecondsSince(startedAt),
      requests: 0,
      reason: undefined,
      error: 'the client left',
    });
    return;
  }

  // No headers or body: the client's TLS handshake follows the empty line.
  clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');

  // Bytes the client sent right behind the CONNECT, which the TLS socket reads first.
  if (head.length > 0) {
    clientSocket.unshift(head);
  }

  // HTTP/1.1 only, the one protocol Node's HTTP server reads.
  const tlsSocket = new TLSSocket(clientSocket, {
    isServer: true,
    secureContext,
    ALPNProtocols: ['http/1.1'],
  });

  let tunnelError: Error | undefined;
  // A tunnel that opens and carries none usually means the client doesn't trust the proxy's CA.
  // Node's client finishes the handshake before it checks the certificate, so then there's no
  // error to record.
  let requests = 0;

  // The first error is the cause; any later one is fallout from it.
  tlsSocket.on('error', (err: Error) => {
    if (tunnelError === undefined) {
      tunnelError = err;
    }
  });

  const closed = new Promise((resolve) => {
    tlsSocket.once('close', resolve);
  });

  // A TLS socket made by hand has no handshake limit of its own. Node marks the end of a server's
  // handshake with 'secure'.
  const handshakeTimer = setTimeout(() => {
    tlsSocket.destroy(new Error(`TLS handshake took over ${timeouts.handshakeMs / 1000} s`));
  }, timeouts.handshakeMs);
  tlsSocket.once('secure', () => {
    clearTimeout(handshakeTimer);
  });

  // Traffic through the TLS socket counts as activity on the client's socket too, so this closes
  // only a tunnel with nothing moving either way.
  clientSocket.setTimeout(timeouts.tunnelIdleMs);
  clientSocket.on('timeout', () => {
    tlsSocket.destroy(new Error(`tunnel idle for ${timeouts.tunnelIdleMs / 1000} s`));
  });

  // Node limits a request's head only on a server that listens. This limit runs whenever no request
  // is in progress, so a client can't hold the tunnel by sending a head a byte at a time.
  let requestsInProgress = 0;
  const startRequestHeadTimer = () =>
    setTimeout(() => {
      tlsSocket.destroy(new Error(`no request head within ${timeouts.requestHeadMs / 1000} s`));
    }, timeouts.requestHeadMs);
  let requestHeadTimer = startRequestHeadTimer();

  // The tunnel's own connections to the site, reused between its requests. If a site ever read one
  // request as two, the extra answer could reach only this tunnel's client.
  const siteAgent = new Agent({ keepAlive: true });

  // Node's HTTP parser for the decrypted bytes: a server that never listens reads requests from a
  // socket handed to it. One per tunnel, so each request knows its tunnel's host. Host isn't
  // required, so a request without one still gets the refusal and its log line.
  const tunnelServer = createServer({ requireHostHeader: false }, (tunnelReq, tunnelRes) => {
    requests += 1;
    requestsInProgress += 1;
    clearTimeout(requestHeadTimer);
    // In progress until its body has arrived and its response has ended, or either has failed.
    Promise.allSettled([finished(tunnelReq), finished(tunnelRes)]).then(() => {
      requestsInProgress -= 1;
      if (requestsInProgress === 0 && !tlsSocket.destroyed) {
        requestHeadTimer = startRequestHeadTimer();
      }
    });
    // The handshake has set the SNI by now, or false if the client sent none.
    const sni = typeof tlsSocket.servername === 'string' ? tlsSocket.servername : undefined;
    // serveRequest handles the request's own failures, so this only catches a bug in it. The line
    // stands in for the request's record.
    serveRequest(
      tunnelReq,
      tunnelRes,
      target.host,
      address,
      sni,
      siteAgent,
      timeouts.siteIdleMs,
      logger,
    ).catch((err: unknown) => {
      tunnelRes.destroy();
      logger.error(
        { method: tunnelReq.method, host: target.host, path: tunnelReq.url, err },
        'request handler failed',
      );
    });
  });

  // Without a listener, Node would close the tunnel with no answer and no log line.
  tunnelServer.on('connect', (tunnelReq, socket) => {
    requests += 1;
    clearTimeout(requestHeadTimer);
    const sni = typeof tlsSocket.servername === 'string' ? tlsSocket.servername : undefined;
    refuseConnectInTunnel(tunnelReq, socket, target.host, address, sni, logger);
  });

  tunnelServer.emit('connection', tlsSocket);

  await closed;
  // In case the tunnel closed before its handshake ended, or while it waited for a request.
  clearTimeout(handshakeTimer);
  clearTimeout(requestHeadTimer);
  // Closes the connections the tunnel kept open to the site.
  siteAgent.destroy();

  logTunnelOutcome(logger, {
    result: tunnelError === undefined ? 'closed' : 'failed',
    connect,
    status: 200,
    durationMs: millisecondsSince(startedAt),
    requests,
    reason: undefined,
    error: tunnelError?.message,
  });
}
