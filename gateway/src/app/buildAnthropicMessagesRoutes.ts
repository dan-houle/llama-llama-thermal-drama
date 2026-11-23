import { Hono } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { MessageBaseHeadersSchema } from '../core/anthropic/schemas/MessageBaseHeaders.ts';
import { MessageBaseQuerySchema } from '../core/anthropic/schemas/MessageBaseQuery.ts';
import { MessageCountTokensParamsSchema } from '../core/anthropic/schemas/MessageCountTokensParams.ts';
import { MessageCreateParamsSchema } from '../core/anthropic/schemas/MessageCreateParams.ts';
import { forwardAnthropicRequest } from '../handlers/forwardAnthropicRequest.ts';
import { limitBodySize } from '../handlers/limitBodySize.ts';
import { requireJsonContentType } from '../handlers/requireJsonContentType.ts';
import type { GatewayEnv } from '../handlers/types/GatewayEnv.ts';
import { validateBody } from '../handlers/validateBody.ts';
import { validateHeaders } from '../handlers/validateHeaders.ts';
import { validateQuery } from '../handlers/validateQuery.ts';

// The Messages API routes Claude Code uses, for buildApp to mount at /anthropic/v1/messages.
export function buildAnthropicMessagesRoutes({
  clientToken,
  maxBodyBytes,
  upstreamHost,
  upstreamPort,
  upstreamKey,
  rewriteSystemMessages,
}: {
  clientToken: string;
  maxBodyBytes: number;
  upstreamHost: string;
  upstreamPort: number;
  upstreamKey: string;
  rewriteSystemMessages: boolean;
}): Hono<GatewayEnv> {
  const forwardingSettings = { upstreamHost, upstreamPort, upstreamKey, rewriteSystemMessages };
  const messages = new Hono<GatewayEnv>();

  // POST only, so any other method, a preflight included, gets 404.
  messages.post(
    '*',
    // The token isn't secret: requiring it in a header makes a web page send a preflight first.
    bearerAuth({ token: clientToken }),
    requireJsonContentType,
    limitBodySize(maxBodyBytes),
    validateQuery(MessageBaseQuerySchema),
    validateHeaders(MessageBaseHeadersSchema),
  );

  messages.post('/', validateBody(MessageCreateParamsSchema), (c) =>
    forwardAnthropicRequest({
      body: c.req.valid('json'),
      logger: c.var.logger,
      reqId: c.var.reqId,
      clientLeftSignal: c.req.raw.signal,
      upstreamPath: '/v1/messages',
      ...forwardingSettings,
    }),
  );

  messages.post('/count_tokens', validateBody(MessageCountTokensParamsSchema), (c) =>
    forwardAnthropicRequest({
      body: c.req.valid('json'),
      logger: c.var.logger,
      reqId: c.var.reqId,
      clientLeftSignal: c.req.raw.signal,
      upstreamPath: '/v1/messages/count_tokens',
      ...forwardingSettings,
    }),
  );

  return messages;
}
