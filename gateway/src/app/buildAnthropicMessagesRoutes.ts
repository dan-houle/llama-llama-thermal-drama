import { Hono } from 'hono';
import { bearerAuth } from 'hono/bearer-auth';
import { bodyLimit } from 'hono/body-limit';
import { MessageBaseHeadersSchema } from '../core/anthropic/schemas/MessageBaseHeaders.ts';
import { MessageBaseQuerySchema } from '../core/anthropic/schemas/MessageBaseQuery.ts';
import { MessageCountTokensParamsSchema } from '../core/anthropic/schemas/MessageCountTokensParams.ts';
import { MessageCreateParamsSchema } from '../core/anthropic/schemas/MessageCreateParams.ts';
import { forwardAnthropicRequest } from '../handlers/forwardAnthropicRequest.ts';
import { requireJsonContentType } from '../handlers/requireJsonContentType.ts';
import type { GatewayEnv } from '../handlers/types/GatewayEnv.ts';
import { validateBody } from '../handlers/validateBody.ts';
import { validateHeaders } from '../handlers/validateHeaders.ts';
import { validateQuery } from '../handlers/validateQuery.ts';

/**
 * The Anthropic Messages API's routes that Claude Code uses, for buildApp to mount at
 * /anthropic/v1/messages, each forwarded to llama-server's route of the same path. Every POST in
 * the group first runs the access control table's checks after the host, in its order: the token,
 * the content type, the body's size, the query and the headers. Each route then checks the body
 * against its own schema. Any other method, a preflight included, gets 404.
 */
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

  messages.post(
    '*',
    // The token isn't secret: requiring it in a header means a web page must send a preflight
    // first, and no route answers OPTIONS.
    bearerAuth({ token: clientToken }),
    requireJsonContentType,
    bodyLimit({ maxSize: maxBodyBytes }),
    validateQuery(MessageBaseQuerySchema),
    validateHeaders(MessageBaseHeadersSchema),
  );

  messages.post('/', validateBody(MessageCreateParamsSchema), (c) =>
    forwardAnthropicRequest({
      body: c.req.valid('json'),
      logger: c.var.logger,
      clientLeftSignal: c.req.raw.signal,
      upstreamPath: '/v1/messages',
      ...forwardingSettings,
    }),
  );

  messages.post('/count_tokens', validateBody(MessageCountTokensParamsSchema), (c) =>
    forwardAnthropicRequest({
      body: c.req.valid('json'),
      logger: c.var.logger,
      clientLeftSignal: c.req.raw.signal,
      upstreamPath: '/v1/messages/count_tokens',
      ...forwardingSettings,
    }),
  );

  return messages;
}
