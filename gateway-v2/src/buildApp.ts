import { randomUUIDv7 } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { anthropicRoutes } from './anthropic/anthropicRoutes.ts';
import type { AppConfig } from './config/types/AppConfig.ts';
import { rejectUnknownHosts } from './guards/rejectUnknownHosts.ts';

// app.decorate adds config; this declares its type.
declare module 'fastify' {
  interface FastifyInstance {
    readonly config: AppConfig;
  }
}

// Builds the app without listening, so tests can inject requests.
export function buildApp(config: AppConfig, options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify({
    genReqId: () => randomUUIDv7(),
    bodyLimit: config.GATEWAY_MAX_BODY_MB * 1024 * 1024,
    forceCloseConnections: true,
    ...options,
  });

  app.decorate('config', config);
  app.addHook('onRequest', rejectUnknownHosts);
  // A web page can send text/plain cross-origin without a preflight.
  app.removeContentTypeParser('text/plain');
  app.register(anthropicRoutes, { prefix: '/anthropic' });
  return app;
}
