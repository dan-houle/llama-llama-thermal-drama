import type { IncomingMessage } from 'node:http';
import type { Socket } from 'node:net';
import type { SecureContext } from 'node:tls';
import type { Logger } from 'ltd-logger/types/Logger';
import type { Allowlist } from '../policy/types/Allowlist.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { checkConnect } from './checkConnect.ts';
import { logTunnelOutcome } from './logTunnelOutcome.ts';
import { sendProxyAnswerOnSocket } from './sendProxyAnswerOnSocket.ts';
import { Tunnel } from './Tunnel.ts';
import type { Timeouts } from './types/Timeouts.ts';
import type { TunnelEnding } from './types/TunnelEnding.ts';

// Checks a CONNECT, then answers it with the reason it gets no tunnel, or with a 200 and runs its
// tunnel. Logs it once it has ended.
export async function serveConnect({
  req,
  clientSocket,
  head,
  secureContext,
  timeouts,
  allowlist,
  logger,
}: {
  req: IncomingMessage;
  clientSocket: Socket;
  head: Buffer;
  secureContext: SecureContext;
  timeouts: Timeouts;
  allowlist: Allowlist;
  logger: Logger;
}): Promise<void> {
  const startedAt = performance.now();
  const connectTarget = req.url ?? '';

  // Node's HTTP server hands over the socket without an 'error' listener, and an 'error' nobody
  // listens for crashes the process.
  clientSocket.on('error', (err: Error) => {
    logger.trace({ connect: connectTarget, err }, 'client socket error');
  });

  const checkResult = await checkConnect({ connectTarget, allowlist });

  let ending: TunnelEnding;
  if (checkResult.result === 'refused') {
    sendProxyAnswerOnSocket(clientSocket, 403, checkResult.reason);
    ending = {
      result: 'refused',
      status: 403,
      reason: checkResult.reason,
      error: undefined,
      requestCount: 0,
    };
  } else if (checkResult.result === 'failed') {
    sendProxyAnswerOnSocket(clientSocket, checkResult.status, checkResult.clientMessage);
    ending = {
      result: 'failed',
      status: checkResult.status,
      reason: undefined,
      error: checkResult.error,
      requestCount: 0,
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
      requestCount: 0,
    };
  } else {
    // No headers or body: the client's TLS handshake follows the empty line.
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    const tunnel = new Tunnel({
      clientSocket,
      head,
      connectHost: checkResult.connectHost,
      siteIpAddress: checkResult.siteIpAddress,
      secureContext,
      timeouts,
      allowlist,
      logger,
    });
    ending = await tunnel.run();
  }

  logTunnelOutcome(logger, { ...ending, connectTarget, durationMs: millisecondsSince(startedAt) });
}
