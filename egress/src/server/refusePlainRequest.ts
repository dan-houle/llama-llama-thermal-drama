import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import { sendText } from './sendText.ts';

// Every site is reached over HTTPS, through a tunnel, so a plain request has nowhere to go.
export function refusePlainRequest(
  req: IncomingMessage,
  res: ServerResponse,
  logger: Logger,
): void {
  sendText(res, 403, 'only CONNECT is allowed');
  logger.warn({ method: req.method, url: req.url, status: 403 }, 'request refused');
}
