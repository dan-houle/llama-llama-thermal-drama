import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';

export function logClientRequestBody(
  request: FastifyRequest,
  _reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  request.log.trace({ clientRequestBody: request.body }, 'client request body');
  done();
}
