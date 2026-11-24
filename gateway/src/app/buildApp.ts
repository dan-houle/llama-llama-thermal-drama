import { Hono } from 'hono';
import type { Logger } from 'ltd-logger/types/Logger';
import type { Config } from '../config/ConfigSchema.ts';
import { answerError } from '../handlers/answerError.ts';
import { assignRequestId } from '../handlers/assignRequestId.ts';
import { logRequests } from '../handlers/logRequests.ts';
import { rejectUnknownHosts } from '../handlers/rejectUnknownHosts.ts';
import type { GatewayEnv } from '../handlers/types/GatewayEnv.ts';
import { buildAnthropicMessagesRoutes } from './buildAnthropicMessagesRoutes.ts';

export function buildApp({ config, logger }: { config: Config; logger: Logger }): Hono<GatewayEnv> {
  const app = new Hono<GatewayEnv>();

  app.use(assignRequestId);
  app.use(logRequests(logger));
  app.use(rejectUnknownHosts);

  app.route(
    '/anthropic/v1/messages',
    buildAnthropicMessagesRoutes({
      clientToken: config.GATEWAY_CLIENT_TOKEN,
      maxBodyBytes: config.GATEWAY_MAX_BODY_MB * 1024 * 1024,
      upstreamHost: config.UPSTREAM_HOST,
      upstreamPort: config.UPSTREAM_PORT,
      upstreamKey: config.UPSTREAM_API_KEY,
      rewriteSystemMessages: config.GATEWAY_REWRITE_SYSTEM_MESSAGES,
    }),
  );

  app.onError(answerError);

  return app;
}
