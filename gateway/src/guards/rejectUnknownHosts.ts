import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';

// Stops DNS rebinding: a rebinding page sends its own domain as Host. For an open issue about
// ltd-gateway, see https://github.com/dan-houle/llama-llama-thermal-drama/issues/51.
const knownHostnames = new Set(['localhost', '127.0.0.1', 'ltd-gateway']);

// Register as an onRequest hook, so an unknown host is refused before its body is read.
export function rejectUnknownHosts(
  request: FastifyRequest,
  reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  if (request.is404 || knownHostnames.has(request.hostname.toLowerCase())) {
    done();
    return;
  }
  reply.callNotFound();
}
