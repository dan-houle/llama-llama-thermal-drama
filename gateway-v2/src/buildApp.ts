import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import { rejectUnknownHosts } from "./guards/rejectUnknownHosts.ts";
import { anthropicRoutes } from "./anthropic/anthropicRoutes.ts";

// Separate from main.ts, so tests can build the app and inject requests
// without listening.
export function buildApp(options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify(options);
  app.addHook("onRequest", rejectUnknownHosts);
  app.register(anthropicRoutes, { prefix: "/anthropic" });
  return app;
}
