import type { Logger } from 'ltd-logger/types/Logger';
import type { TunnelOutcome } from './types/TunnelOutcome.ts';

export function logTunnelOutcome(logger: Logger, outcome: TunnelOutcome): void {
  const message = `tunnel ${outcome.result}`;
  // The line's order: the tunnel, how it ended, then how long it was open and what it carried.
  const fields = {
    connect: outcome.connectTarget,
    status: outcome.status,
    reason: outcome.reason,
    error: outcome.error,
    durationMs: outcome.durationMs,
    requests: outcome.requestCount,
  };
  if (outcome.result === 'closed') {
    logger.info(fields, message);
  } else {
    logger.warn(fields, message);
  }
}
