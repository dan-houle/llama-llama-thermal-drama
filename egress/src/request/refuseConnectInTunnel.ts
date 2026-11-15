import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Logger } from 'pino';
import { logRequestOutcome } from '../log/logRequestOutcome.ts';
import { endWithStatus } from '../tunnel/endWithStatus.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';

const REASON = 'CONNECT not allowed in a tunnel';

// A tunnel inside a tunnel would carry bytes the proxy never parses.
export function refuseConnectInTunnel(
  req: IncomingMessage,
  socket: Duplex,
  host: string,
  address: string,
  sni: string | undefined,
  logger: Logger,
): void {
  const startedAt = performance.now();
  endWithStatus(socket, 403, REASON);
  logRequestOutcome(logger, {
    result: 'refused',
    host,
    address,
    sni,
    hostHeaders: req.headersDistinct['host'] ?? [],
    method: req.method ?? '',
    path: req.url ?? '',
    status: 403,
    responseBytes: 0,
    durationMs: millisecondsSince(startedAt),
    reason: REASON,
    error: undefined,
  });
}
