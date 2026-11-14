import type { Logger } from 'pino';
import type { RequestOutcome } from '../request/types/RequestOutcome.ts';

export function logRequestOutcome(logger: Logger, outcome: RequestOutcome): void {
  const { result, ...fields } = outcome;
  const message = `request ${result}`;
  if (result === 'completed') {
    logger.info(fields, message);
  } else {
    logger.warn(fields, message);
  }
}
