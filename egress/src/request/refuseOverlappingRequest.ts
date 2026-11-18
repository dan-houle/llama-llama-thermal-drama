import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Logger } from 'pino';
import { logRequestOutcome } from '../log/logRequestOutcome.ts';

const REASON = 'another request is in progress';

// Closes the tunnel on a request sent while another is in progress, so the site never gets two at
// once and none waits in a queue.
export function refuseOverlappingRequest({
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
  socket.destroy(new Error(REASON));
  logRequestOutcome(logger, {
    result: 'refused',
    connectHost,
    siteIpAddress,
    sni,
    method: req.method ?? '',
    requestTarget: req.url ?? '',
    headers: req.headersDistinct,
    // The tunnel closes unanswered, before any body is read.
    body: undefined,
    status: undefined,
    responseBytes: 0,
    durationMs: 0,
    reason: REASON,
    error: undefined,
  });
}
