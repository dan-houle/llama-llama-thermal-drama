import { randomUUIDv7 } from "node:crypto";
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import type { AppConfig } from "./config/types/AppConfig.ts";
import { rejectUnknownHosts } from "./guards/rejectUnknownHosts.ts";
import { anthropicRoutes } from "./anthropic/anthropicRoutes.ts";

// Added to the app with app.decorate, this declares its type
declare module "fastify" {
  interface FastifyInstance {
    readonly config: AppConfig;
  }
}

// Separate from main.ts, so tests can build the app and inject requests
// without listening.
export function buildApp(
  config: AppConfig,
  options: FastifyServerOptions = {},
): FastifyInstance {
  const app = Fastify({
    genReqId: () => randomUUIDv7(),
    bodyLimit: config.GATEWAY_MAX_BODY_MB * 1024 * 1024,
    ...options,
  });

  app.decorate("config", config);

  app.addHook("onRequest", rejectUnknownHosts);

  // Only JSON, which a web page can't send cross-origin without a preflight.
  app.removeContentTypeParser("text/plain");

  app.register(anthropicRoutes, { prefix: "/anthropic" });

  return app;
}
