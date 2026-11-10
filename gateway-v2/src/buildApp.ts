import { randomUUIDv7 } from "node:crypto";
import Fastify, {
  type FastifyInstance,
  type FastifyServerOptions,
} from "fastify";
import type { Config } from "./config/ConfigSchema.ts";
import { rejectUnknownHosts } from "./guards/rejectUnknownHosts.ts";
import { anthropicRoutes } from "./anthropic/anthropicRoutes.ts";
import type { Upstream } from "./upstream/types/Upstream.ts";

// These are added to the app with app.decorate, this declares their types
declare module "fastify" {
  interface FastifyInstance {
    readonly config: Config;
    readonly clientToken: string;
    readonly upstream: Upstream;
  }
}

// Separate from main.ts, so tests can build the app and inject requests
// without listening.
export function buildApp(
  config: Config,
  upstreamKey: string,
  options: FastifyServerOptions = {},
): FastifyInstance {
  const app = Fastify({
    genReqId: () => randomUUIDv7(),
    bodyLimit: config.GATEWAY_MAX_BODY_MB * 1024 * 1024,
    ...options,
  });

  app.decorate("config", config);

  app.decorate("clientToken", config.GATEWAY_CLIENT_TOKEN);

  app.decorate("upstream", {
    host: config.UPSTREAM_HOST,
    port: config.UPSTREAM_PORT,
    key: upstreamKey,
  });

  app.addHook("onRequest", rejectUnknownHosts);

  // Only JSON, which a web page can't send cross-origin without a preflight.
  app.removeContentTypeParser("text/plain");

  app.register(anthropicRoutes, { prefix: "/anthropic" });

  return app;
}
