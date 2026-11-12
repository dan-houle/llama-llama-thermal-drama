import type { FastifyBaseLogger } from 'fastify';
import type { UpstreamRequestOutcome } from '../upstream/types/UpstreamRequestOutcome.ts';

/**
 * Fastify logs any 502 at error itself, so a failure here is only a warning.
 */
export function logUpstreamRequestOutcome(
  log: FastifyBaseLogger,
  outcome: UpstreamRequestOutcome,
): void {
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
