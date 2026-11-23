import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Logger } from 'ltd-logger/types/Logger';
import { sendProxyAnswerOnSocket } from '../tunnel/sendProxyAnswerOnSocket.ts';
import { logRequestOutcome } from './logRequestOutcome.ts';

const REASON = 'CONNECT not allowed in a tunnel';

// A tunnel inside a tunnel would carry bytes the proxy never parses.
export function refuseConnectInTunnel({
  req,
  socket,
  connectHost,
  siteIpAddress,
  sni,
  logger,
}: {
  req: IncomingMessage;
  socket: Duplex;
  connectHost: string;
  siteIpAddress: string;
  sni: string | undefined;
  logger: Logger;
}): void {
  sendProxyAnswerOnSocket(socket, 403, REASON);
  logRequestOutcome(logger, {
    result: 'refused',
    connectHost,
    siteIpAddress,
    sni,
    method: req.method ?? '',
    requestTarget: req.url ?? '',
    headers: req.headersDistinct,
    // What follows a CONNECT is a tunnel's bytes.
    body: undefined,
    status: 403,
    responseBytes: 0,
    // Answered at once, with no body to wait for.
    durationMs: 0,
    reason: REASON,
    error: undefined,
  });
}
