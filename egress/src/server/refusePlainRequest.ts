import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import { sendText } from './sendText.ts';

// Sites are reached only over HTTPS, through a CONNECT tunnel, so a plain-HTTP request is refused.
export function refusePlainRequest(
  req: IncomingMessage,
  res: ServerResponse,
  logger: Logger,
): void {
  sendText(res, 403, 'only HTTPS is allowed');
  logger.warn({ method: req.method, url: req.url, status: 403 }, 'request refused');
}
