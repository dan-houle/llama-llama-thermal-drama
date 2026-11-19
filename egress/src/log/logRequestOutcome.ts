import type { RequestOutcome } from '../request/types/RequestOutcome.ts';
import type { Logger } from './Logger.ts';

export function logRequestOutcome(logger: Logger, outcome: RequestOutcome): void {
  const message = `request ${outcome.result}`;
  // The line's order: the request, how it ended, its measurements, then details, longest last.
  const fields = {
    method: outcome.method,
    host: outcome.connectHost,
    path: outcome.requestTarget,
    status: outcome.status,
    reason: outcome.reason,
    error: outcome.error,
    durationMs: outcome.durationMs,
    responseBytes: outcome.responseBytes,
    sni: outcome.sni,
    address: outcome.siteIpAddress,
    headers: outcome.headers,
    body: outcome.body,
  };
  if (outcome.result === 'completed') {
    logger.info(fields, message);
  } else {
    logger.warn(fields, message);
  }
}
