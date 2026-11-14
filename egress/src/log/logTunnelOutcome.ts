import type { Logger } from 'pino';
import type { TunnelOutcome } from '../tunnel/types/TunnelOutcome.ts';

// One line per tunnel, once it has ended. Anything but a clean close is a warning.
export function logTunnelOutcome(logger: Logger, outcome: TunnelOutcome): void {
  const { result, ...fields } = outcome;
  const message = `tunnel ${result}`;
  if (result === 'closed') {
    logger.info(fields, message);
  } else {
    logger.warn(fields, message);
  }
}
