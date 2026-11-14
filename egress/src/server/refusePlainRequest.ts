import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';

/**
 * Answers a request that isn't a CONNECT with 403 and logs it. Every allowed site is HTTPS, reached
 * through a tunnel, so a plain request has nowhere to go.
 */
export function refusePlainRequest(
  req: IncomingMessage,
  res: ServerResponse,
  logger: Logger,
): void {
  // The newline ends the text cleanly in a terminal, such as curl's output.
  const body = 'ltd-egress: only CONNECT is allowed\n';
  res.writeHead(403, {
    'content-type': 'text/plain',
    'content-length': Buffer.byteLength(body),
    connection: 'close',
  });
  res.end(body);
  logger.warn({ method: req.method, url: req.url, status: 403 }, 'request refused');
}
