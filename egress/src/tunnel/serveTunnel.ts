import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import type { SecureContext } from 'node:tls';
import type { Logger } from 'pino';
import { logTunnelOutcome } from '../log/logTunnelOutcome.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { checkConnect } from './checkConnect.ts';
import { endWithStatus } from './endWithStatus.ts';
import { runTunnel } from './runTunnel.ts';
import type { Timeouts } from './types/Timeouts.ts';
import type { TunnelEnding } from './types/TunnelEnding.ts';

// Checks a CONNECT, then answers it with the reason it gets no tunnel, or runs its tunnel. Logs it
// once it has ended.
export async function serveTunnel({
  req,
  clientSocket,
  head,
  secureContext,
  timeouts,
  logger,
}: {
  req: IncomingMessage;
  clientSocket: Socket;
  head: Buffer;
  secureContext: SecureContext;
  timeouts: Timeouts;
  logger: Logger;
}): Promise<void> {
  const startedAt = performance.now();
  const connect = req.url ?? '';

  // Node's HTTP server hands over the socket without an 'error' listener, and an 'error' nobody
  // listens for crashes the process.
  clientSocket.on('error', (err: Error) => {
    logger.trace({ connect, err }, 'client socket error');
  });

  const check = await checkConnect(connect);

  let ending: TunnelEnding;
  if (check.result === 'refused') {
    endWithStatus(clientSocket, 403, check.reason);
    ending = {
      result: 'refused',
      status: 403,
      reason: check.reason,
      error: undefined,
      requests: 0,
    };
  } else if (check.result === 'failed') {
    endWithStatus(clientSocket, check.status, check.message);
    ending = {
      result: 'failed',
      status: check.status,
      reason: undefined,
      error: check.error,
      requests: 0,
    };
  } else if (clientSocket.destroyed || clientSocket.readableEnded) {
    // The client reset or ended its socket during the lookup. A TLS socket over it would never
    // learn that, so the tunnel would stay open and never be logged.
    clientSocket.destroy();
    ending = {
      result: 'failed',
      status: undefined,
      reason: undefined,
      error: 'the client left',
      requests: 0,
    };
  } else {
    ending = await runTunnel({
      clientSocket,
      head,
      host: check.host,
      address: check.address,
      secureContext,
      timeouts,
      logger,
    });
  }

  logTunnelOutcome(logger, { ...ending, connect, durationMs: millisecondsSince(startedAt) });
}
