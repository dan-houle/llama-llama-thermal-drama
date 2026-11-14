import type { Logger } from 'pino';
import type { TunnelOutcome } from '../tunnel/types/TunnelOutcome.ts';

export function logTunnelOutcome(logger: Logger, outcome: TunnelOutcome): void {
  const { result, ...fields } = outcome;
  const message = `tunnel ${result}`;
  if (result === 'closed') {
    logger.info(fields, message);
  } else {
    logger.warn(fields, message);
  }
}
