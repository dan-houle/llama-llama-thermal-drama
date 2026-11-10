import type {
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from "fastify";

/**
 * Use an onRequest hook to verify that the client is sending the agreed
 * non-secret token. This is to force any compromised browser to send a
 * preflight request before sending `authorization` cross-origin. No routes in
 * the app will match OPTIONS and will 404.
 */
export function rejectWithoutClientToken(
  request: FastifyRequest,
  reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  if (
    request.headers.authorization === `Bearer ${request.server.clientToken}`
  ) {
    done();
    return;
  }
  reply.code(401);
  done(new Error("missing or wrong client token"));
}
