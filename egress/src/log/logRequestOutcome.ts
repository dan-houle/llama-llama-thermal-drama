import type { Logger } from 'pino';
import type { RequestOutcome } from '../request/types/RequestOutcome.ts';

export function logRequestOutcome(logger: Logger, outcome: RequestOutcome): void {
  const message = `request ${outcome.result}`;
  // In a reader's order: the request, how it ended, its measurements, then the details, with the
  // longest fields last.
  const fields = {
    method: outcome.method,
    host: outcome.host,
    path: outcome.path,
    status: outcome.status,
    reason: outcome.reason,
    error: outcome.error,
    durationMs: outcome.durationMs,
    responseBytes: outcome.responseBytes,
    sni: outcome.sni,
    address: outcome.address,
    headers: outcome.headers,
    body: outcome.body,
  };
  if (outcome.result === 'completed') {
    logger.info(fields, message);
  } else {
    logger.warn(fields, message);
  }
}
