import type {
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from "fastify";

// Stops DNS rebinding: a rebinding page sends its own domain as Host.
// @see: docs/backlog.md for an open issue about ltd-gateway.
const knownHostnames = new Set(["localhost", "127.0.0.1", "ltd-gateway"]);

// Use an onRequest hook to return 404 if a request has an unknown hostname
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
