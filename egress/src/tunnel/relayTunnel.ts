import { once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { createConnection } from 'node:net';
import type { Duplex } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Logger } from 'pino';
import { logTunnelOutcome } from '../log/logTunnelOutcome.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { isRejected } from '../util/isRejected.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { endWithStatus } from './endWithStatus.ts';
import { parseConnectTarget } from './parseConnectTarget.ts';

/**
 * Connects to the CONNECT target and relays bytes both ways until both sides have closed, then logs
 * one line for the tunnel. It takes the server's connect event arguments, with the client's socket
 * named apart from the site's. The proxy sees the target and the byte counts, not what's inside.
 */
export async function relayTunnel(
  req: IncomingMessage,
  clientSocket: Duplex,
  head: Buffer,
  logger: Logger,
): Promise<void> {
  const startedAt = performance.now();
  const connect = req.url ?? '';
  // Node's HTTP server removes its own 'error' listener before handing the socket over, and an
  // 'error' with no listener crashes the process. The pipelines below listen once they start, but
  // until then nothing else does: while connecting to the site, and when answering 400 or 502.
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
      error: 'CONNECT target must be host:port',
    });
    return;
  }

  // Half-open, as Node's HTTP server makes the client's socket, so each direction closes on its own:
  // if the site finishes sending first, the client can still send to it.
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
      error: errorMessage(error),
    });
    return;
  }

  // A status line, then the empty line that ends the head: no headers, and no body.
  clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  if (head.length > 0) {
    siteSocket.write(head);
  }
  // Each direction ends on its own. If one fails, pipeline destroys both sockets, which ends the other.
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
    error: failure === undefined ? undefined : errorMessage(failure.reason),
  });
}
