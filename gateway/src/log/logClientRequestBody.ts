import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';

/**
 * Trace log the full client request body
 */
export function logClientRequestBody(
  request: FastifyRequest,
  _reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  request.log.trace({ clientRequestBody: request.body }, 'client request body');
  done();
}
