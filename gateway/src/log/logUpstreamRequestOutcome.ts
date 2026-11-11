import type { FastifyBaseLogger } from 'fastify';
import type { UpstreamRequestOutcome } from '../upstream/types/UpstreamRequestOutcome.ts';

/**
 * One line per upstream request, named like Fastify's own "request completed". An error status or a
 * failure is a warning; Fastify logs any 502 itself.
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
