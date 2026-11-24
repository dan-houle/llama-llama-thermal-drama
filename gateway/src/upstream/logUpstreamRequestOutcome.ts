import type { Logger } from 'ltd-logger/types/Logger';
import type { UpstreamRequestOutcome } from './types/UpstreamRequestOutcome.ts';

// The gateway logs its own 502 at error, so a failure here is only a warning.
export function logUpstreamRequestOutcome(
  logger: Logger,
  reqId: string,
  outcome: UpstreamRequestOutcome,
): void {
  const { result, ...outcomeFields } = outcome;
  const fields = { reqId, ...outcomeFields };
  const message = `upstream request ${result}`;
  const failed =
    result === 'failed' || (outcome.upstreamStatus !== undefined && outcome.upstreamStatus >= 400);
  if (failed) {
    logger.warn(fields, message);
  } else {
    logger.info(fields, message);
  }
}
