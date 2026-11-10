import { randomUUIDv7 } from "node:crypto";
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import type { Config } from "./config/ConfigSchema.ts";
import { rejectUnknownHosts } from "./guards/rejectUnknownHosts.ts";
import { anthropicRoutes } from "./anthropic/anthropicRoutes.ts";

// config is added to the app with app.decorate, this declares the type
declare module "fastify" {
  interface FastifyInstance {
    readonly config: Config;
  }
}

// Separate from main.ts, so tests can build the app and inject requests
// without listening.
export function buildApp(
  config: Config,
  options: FastifyServerOptions = {},
): FastifyInstance {
  const app = Fastify({
    genReqId: () => randomUUIDv7(),
    ...options,
  });
  app.decorate("config", config);
  app.addHook("onRequest", rejectUnknownHosts);
  app.register(anthropicRoutes, { prefix: "/anthropic" });
  return app;
}
