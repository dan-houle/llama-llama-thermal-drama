import { createServer, type IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { TLSSocket, type SecureContext } from 'node:tls';
import type { Logger } from 'pino';
import { logTunnelOutcome } from '../log/logTunnelOutcome.ts';
import { connectRefusal } from '../policy/connectRefusal.ts';
import { refuseConnectInTunnel } from '../request/refuseConnectInTunnel.ts';
import { serveRequest } from '../request/serveRequest.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { endWithStatus } from './endWithStatus.ts';
import { parseConnectTarget } from './parseConnectTarget.ts';

// Answers a CONNECT, then decrypts the tunnel with the proxy's own certificate and serves each
// request in it. Logs the tunnel once it has closed.
export async function serveTunnel(
  req: IncomingMessage,
  clientSocket: Duplex,
  head: Buffer,
  secureContext: SecureContext,
  logger: Logger,
): Promise<void> {
  const startedAt = performance.now();
  const connect = req.url ?? '';

  // Node's HTTP server hands over the socket without an 'error' listener, and an 'error' nobody
  // listens for crashes the process.
  clientSocket.on('error', (err: Error) => {
    logger.trace({ err, connect }, 'client socket error');
  });

  const target = parseConnectTarget(connect);
  if (target === null) {
    endWithStatus(clientSocket, 400, 'CONNECT target must be host:port');
    logTunnelOutcome(logger, {
      result: 'failed',
      connect,
      status: 400,
      durationMs: millisecondsSince(startedAt),
      reason: undefined,
      error: 'CONNECT target must be host:port',
    });
    return;
  }

  // Before connecting, so a refused name never reaches a DNS resolver.
  const refusal = connectRefusal(target);
  if (refusal !== null) {
    endWithStatus(clientSocket, 403, refusal);
    logTunnelOutcome(logger, {
      result: 'refused',
      connect,
      status: 403,
      durationMs: millisecondsSince(startedAt),
      reason: refusal,
      error: undefined,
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

  // The first error is the cause; any later one is fallout from it.
  tlsSocket.on('error', (err: Error) => {
    if (tunnelError === undefined) {
      tunnelError = err;
    }
  });

  const closed = new Promise((resolve) => {
    tlsSocket.once('close', resolve);
  });

  // Node's HTTP parser, for the decrypted bytes: a server that never listens reads requests from a
  // socket handed to it. One per tunnel, so each request knows its tunnel's host from here. Host
  // isn't required, so a request without one still gets the refusal and its log line.
  const tunnelServer = createServer({ requireHostHeader: false }, (tunnelReq, tunnelRes) => {
    // The handshake has set the SNI by now, or false if the client sent none.
    const sni = typeof tlsSocket.servername === 'string' ? tlsSocket.servername : undefined;
    // serveRequest handles the request's own failures, so this only catches a bug in it.
    serveRequest(tunnelReq, tunnelRes, target.host, sni, logger).catch((err: unknown) => {
      tunnelRes.destroy();
      logger.error({ err }, 'request handler failed');
    });
  });

  // Without a listener, Node would close the tunnel with no answer and no log line.
  tunnelServer.on('connect', (tunnelReq, socket) => {
    const sni = typeof tlsSocket.servername === 'string' ? tlsSocket.servername : undefined;
    refuseConnectInTunnel(tunnelReq, socket, target.host, sni, logger);
  });

  tunnelServer.emit('connection', tlsSocket);

  await closed;

  logTunnelOutcome(logger, {
    result: tunnelError === undefined ? 'closed' : 'failed',
    connect,
    status: 200,
    durationMs: millisecondsSince(startedAt),
    reason: undefined,
    error: tunnelError?.message,
  });
}
