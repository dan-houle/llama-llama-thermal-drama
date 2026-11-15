import type { Logger } from 'pino';
import type { TunnelOutcome } from '../tunnel/types/TunnelOutcome.ts';

export function logTunnelOutcome(logger: Logger, outcome: TunnelOutcome): void {
  const message = `tunnel ${outcome.result}`;
  // In a reader's order: the tunnel, how it ended, then how long it was open.
  const fields = {
    connect: outcome.connect,
    status: outcome.status,
    reason: outcome.reason,
    error: outcome.error,
    durationMs: outcome.durationMs,
  };
  if (outcome.result === 'closed') {
    logger.info(fields, message);
  } else {
    logger.warn(fields, message);
  }
}
