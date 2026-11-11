import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';
import { errorWithStatus } from '../errors/errorWithStatus.ts';

/**
 * Register as an onRequest hook. The token isn't secret: requiring it in a header means a web page
 * must send a preflight first, and no route answers OPTIONS.
 */
export function rejectWithoutClientToken(
  request: FastifyRequest,
  _reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  const expected = `Bearer ${request.server.config.GATEWAY_CLIENT_TOKEN}`;
  if (request.headers.authorization !== expected) {
    done(errorWithStatus({ statusCode: 401, message: 'missing or wrong client token' }));
    return;
  }
  done();
}
