import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from '../log/Logger.ts';
import { sendProxyAnswer } from './sendProxyAnswer.ts';

const REASON = 'only HTTPS is allowed';

export function refuseRequestOutsideTunnel({
  req,
  res,
  logger,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  logger: Logger;
}): void {
  sendProxyAnswer(res, 403, REASON);
  logger.warn(
    // The logger redacts credentials in headers.
    { method: req.method, url: req.url, status: 403, reason: REASON, headers: req.headersDistinct },
    'request refused',
  );
}
