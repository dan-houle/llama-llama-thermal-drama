import { once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { createConnection } from 'node:net';
import type { Duplex } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Logger } from 'pino';
import { logTunnelOutcome } from '../log/logTunnelOutcome.ts';
import { connectRefusal } from '../policy/connectRefusal.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { isRejected } from '../util/isRejected.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { endWithStatus } from './endWithStatus.ts';
import { parseConnectTarget } from './parseConnectTarget.ts';

// Relays a CONNECT tunnel until both sides have closed, then logs it once.
export async function relayTunnel(
  req: IncomingMessage,
  clientSocket: Duplex,
  head: Buffer,
  logger: Logger,
): Promise<void> {
  const startedAt = performance.now();
  const connect = req.url ?? '';
  // Node's HTTP server hands over the socket without an 'error' listener, and an 'error' nobody
  // listens for crashes the process. The pipelines below listen only once the site has connected.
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
      bytesSent: 0,
      bytesReceived: 0,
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
      bytesSent: 0,
      bytesReceived: 0,
      durationMs: millisecondsSince(startedAt),
      reason: refusal,
      error: undefined,
    });
    return;
  }

  // Half-open, like the client's socket, so the client can keep sending after the site finishes.
  const siteSocket = createConnection({
    host: target.host,
    port: target.port,
    allowHalfOpen: true,
  });

  try {
    await once(siteSocket, 'connect');
  } catch (error) {
    endWithStatus(clientSocket, 502, 'could not connect to the site');
    logTunnelOutcome(logger, {
      result: 'failed',
      connect,
      status: 502,
      bytesSent: 0,
      bytesReceived: 0,
      durationMs: millisecondsSince(startedAt),
      reason: undefined,
      error: errorMessage(error),
    });
    return;
  }

  // No headers or body: the tunnel's bytes follow the empty line.
  clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  if (head.length > 0) {
    siteSocket.write(head);
  }
  // If one direction fails, pipeline destroys both sockets, which ends the other.
  const directions = await Promise.allSettled([
    pipeline(clientSocket, siteSocket),
    pipeline(siteSocket, clientSocket),
  ]);
  const failure = directions.find(isRejected);
  logTunnelOutcome(logger, {
    result: failure === undefined ? 'closed' : 'failed',
    connect,
    status: 200,
    bytesSent: siteSocket.bytesWritten,
    bytesReceived: siteSocket.bytesRead,
    durationMs: millisecondsSince(startedAt),
    reason: undefined,
    error: failure === undefined ? undefined : errorMessage(failure.reason),
  });
}
