import type {
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
} from "fastify";

// Stops DNS rebinding: a rebinding page sends its own domain as Host.
// ltd-gateway is the exception (docs/backlog.md).
const knownHostnames = new Set(["localhost", "127.0.0.1", "ltd-gateway"]);

// An onRequest hook, so it runs before the body is read. Any port, since the
// published port can change. Another host gets the same 404 as an unknown
// path; a request that's already a 404 is left to the not-found handler,
// which would answer differently if called twice.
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
