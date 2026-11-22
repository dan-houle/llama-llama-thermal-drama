import { Hono } from 'hono';
import type { Logger } from 'pino';
import type { Config } from '../config/ConfigSchema.ts';
import { answerError } from '../handlers/answerError.ts';
import { assignRequestId } from '../handlers/assignRequestId.ts';
import { logRequests } from '../handlers/logRequests.ts';
import { rejectUnknownHosts } from '../handlers/rejectUnknownHosts.ts';
import type { GatewayEnv } from '../handlers/types/GatewayEnv.ts';
import { buildAnthropicMessagesRoutes } from './buildAnthropicMessagesRoutes.ts';

// Builds the app without listening, so tests can send it requests.
export function buildApp(config: Config, logger: Logger): Hono<GatewayEnv> {
  const app = new Hono<GatewayEnv>();

  app.use(assignRequestId);
  app.use(logRequests(logger));
  app.use(rejectUnknownHosts);

  // The Anthropic Messages API's routes that Claude Code uses.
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
