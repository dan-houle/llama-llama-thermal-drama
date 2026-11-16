import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Logger } from 'pino';
import { logRequestOutcome } from '../log/logRequestOutcome.ts';
import { endWithStatus } from '../tunnel/endWithStatus.ts';

const REASON = 'CONNECT not allowed in a tunnel';

// A tunnel inside a tunnel would carry bytes the proxy never parses.
export function refuseConnectInTunnel({
  req,
  socket,
  host,
  address,
  sni,
  logger,
}: {
  req: IncomingMessage;
  socket: Duplex;
  host: string;
  address: string;
  sni: string | undefined;
  logger: Logger;
}): void {
  endWithStatus(socket, 403, REASON);
  logRequestOutcome(logger, {
    result: 'refused',
    host,
    address,
    sni,
    method: req.method ?? '',
    path: req.url ?? '',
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
