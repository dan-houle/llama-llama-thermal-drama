import { randomUUIDv7 } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { AppConfig } from './config/types/AppConfig.ts';
import { rejectUnknownHosts } from './guards/rejectUnknownHosts.ts';
import { anthropicRoutes } from './anthropic/anthropicRoutes.ts';

// Added to the app with app.decorate, this declares its type
declare module 'fastify' {
  interface FastifyInstance {
    readonly config: AppConfig;
  }
}

/**
 * Bootstrap the app. This function can also be used in tests without bringing up a server.
 *
 * - decorate the app with config
 * - add a hook to reject unknown hosts
 * - remove the text/plain parser so only json is supported
 * - register the routes
 */
export function buildApp(config: AppConfig, options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify({
    genReqId: () => randomUUIDv7(),
    bodyLimit: config.GATEWAY_MAX_BODY_MB * 1024 * 1024,
    ...options,
  });

  app.decorate('config', config);
  app.addHook('onRequest', rejectUnknownHosts);
  app.removeContentTypeParser('text/plain');
  app.register(anthropicRoutes, { prefix: '/anthropic' });
  return app;
}
