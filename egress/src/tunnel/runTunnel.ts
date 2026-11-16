import { createServer } from 'node:http';
import { Agent } from 'node:https';
import type { Socket } from 'node:net';
import { finished } from 'node:stream/promises';
import { TLSSocket, type SecureContext } from 'node:tls';
import type { Logger } from 'pino';
import { refuseConnectInTunnel } from '../request/refuseConnectInTunnel.ts';
import { serveRequest } from '../request/serveRequest.ts';
import type { Timeouts } from './types/Timeouts.ts';
import type { TunnelEnding } from './types/TunnelEnding.ts';

// Answers an allowed CONNECT, decrypts the tunnel with the proxy's own certificate and serves each
// request in it. Resolves once the tunnel has closed, with how it ended.
export async function runTunnel({
  clientSocket,
  head,
  connectHost,
  siteIpAddress,
  secureContext,
  timeouts,
  logger,
}: {
  clientSocket: Socket;
  head: Buffer;
  connectHost: string;
  siteIpAddress: string;
  secureContext: SecureContext;
  timeouts: Timeouts;
  logger: Logger;
}): Promise<TunnelEnding> {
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
  let requestCount = 0;

  // The first error is the cause; any later one is fallout from it.
  tlsSocket.on('error', (error: Error) => {
    if (tunnelError === undefined) {
      tunnelError = error;
    }
  });

  const tunnelClosed = new Promise((resolve) => {
    tlsSocket.once('close', resolve);
  });

  // A TLS socket made by hand has no handshake limit of its own. Node marks the end of a server's
  // handshake with 'secure'.
  const handshakeTimer = setTimeout(() => {
    tlsSocket.destroy(new Error(`TLS handshake took over ${timeouts.handshakeTimeoutMs / 1000} s`));
  }, timeouts.handshakeTimeoutMs);
  tlsSocket.once('secure', () => {
    clearTimeout(handshakeTimer);
  });

  // Traffic through the TLS socket counts as activity on the client's socket too, so this closes
  // only a tunnel with nothing moving either way.
  clientSocket.setTimeout(timeouts.tunnelIdleTimeoutMs);
  clientSocket.on('timeout', () => {
    tlsSocket.destroy(new Error(`tunnel idle for ${timeouts.tunnelIdleTimeoutMs / 1000} s`));
  });

  // Node limits a request's head only on a server that listens. This limit runs whenever no request
  // is in progress, so a client can't hold the tunnel by sending a head a byte at a time.
  let requestsInProgress = 0;
  const startRequestHeadTimer = () =>
    setTimeout(() => {
      tlsSocket.destroy(
        new Error(`no request head within ${timeouts.requestHeadTimeoutMs / 1000} s`),
      );
    }, timeouts.requestHeadTimeoutMs);
  let requestHeadTimer = startRequestHeadTimer();

  // The tunnel's own connections to the site, reused between its requests. If a site ever read one
  // request as two, the extra answer could reach only this tunnel's client.
  const siteAgent = new Agent({ keepAlive: true });

  // Node's HTTP parser for the decrypted bytes: a server that never listens reads requests from a
  // socket handed to it. One per tunnel, so each request knows its tunnel's host. Host isn't
  // required, so a request without one still gets the refusal and its log line.
  const tunnelServer = createServer({ requireHostHeader: false }, (tunnelReq, tunnelRes) => {
    requestCount += 1;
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
    serveRequest({
      req: tunnelReq,
      res: tunnelRes,
      connectHost,
      siteIpAddress,
      sni,
      siteAgent,
      siteIdleTimeoutMs: timeouts.siteIdleTimeoutMs,
      logger,
    }).catch((err: unknown) => {
      tunnelRes.destroy();
      logger.error(
        { method: tunnelReq.method, host: connectHost, path: tunnelReq.url, err },
        'request handler failed',
      );
    });
  });

  // Without a listener, Node would close the tunnel with no answer and no log line.
  tunnelServer.on('connect', (tunnelReq, socket) => {
    requestCount += 1;
    clearTimeout(requestHeadTimer);
    const sni = typeof tlsSocket.servername === 'string' ? tlsSocket.servername : undefined;
    refuseConnectInTunnel({ req: tunnelReq, socket, connectHost, siteIpAddress, sni, logger });
  });

  tunnelServer.emit('connection', tlsSocket);

  await tunnelClosed;

  // In case the tunnel closed before its handshake ended, or while it waited for a request.
  clearTimeout(handshakeTimer);
  clearTimeout(requestHeadTimer);

  // Closes the connections the tunnel kept open to the site.
  siteAgent.destroy();

  return {
    result: tunnelError === undefined ? 'closed' : 'failed',
    status: 200,
    reason: undefined,
    error: tunnelError?.message,
    requestCount,
  };
}
