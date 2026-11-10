import type {
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from "fastify";

/**
 * Use a preValidation hook to log the body as the client sent it, at trace.
 * It runs before the schema check, so a body the schema refuses is logged too.
 */
export function logClientRequestBody(
  request: FastifyRequest,
  _reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  request.log.trace({ clientBody: request.body }, "client request body");
  done();
}
