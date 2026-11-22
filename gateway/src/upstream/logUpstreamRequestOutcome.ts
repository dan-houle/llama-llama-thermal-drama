import type { Logger } from 'pino';
import type { UpstreamRequestOutcome } from './types/UpstreamRequestOutcome.ts';

/**
 * The gateway logs its own 502 at error, so a failure here is only a warning.
 */
export function logUpstreamRequestOutcome(log: Logger, outcome: UpstreamRequestOutcome): void {
  const { result, ...fields } = outcome;
  const message = `upstream request ${result}`;
  const failed =
    result === 'errored' || (outcome.upstreamStatus !== undefined && outcome.upstreamStatus >= 400);
  if (failed) {
    log.warn(fields, message);
  } else {
    log.info(fields, message);
  }
}
