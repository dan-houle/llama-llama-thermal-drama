import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import { anthropicRoutes } from "./anthropic/anthropicRoutes.ts";

// Separate from main.ts, so tests can build the app and inject requests
// without listening.
export function buildApp(options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify(options);
  app.register(anthropicRoutes, { prefix: "/anthropic" });
  return app;
}
