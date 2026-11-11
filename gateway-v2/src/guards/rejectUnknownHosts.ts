import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';

// Stops DNS rebinding: a rebinding page sends its own domain as Host. docs/backlog.md has an open
// issue about ltd-gateway.
const knownHostnames = new Set(['localhost', '127.0.0.1', 'ltd-gateway']);

// Register as an onRequest hook, so an unknown host gets the same 404 as an unknown path, before
// its body is read.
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
