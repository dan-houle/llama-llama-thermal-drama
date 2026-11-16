import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import { sendText } from './sendText.ts';

const REASON = 'only HTTPS is allowed';

export function refusePlainRequest({
  req,
  res,
  logger,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  logger: Logger;
}): void {
  sendText(res, 403, REASON);
  logger.warn(
    // The logger redacts credentials in headers.
    { method: req.method, url: req.url, status: 403, reason: REASON, headers: req.headersDistinct },
    'request refused',
  );
}
