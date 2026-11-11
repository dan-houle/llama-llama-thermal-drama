import {
  TypeBoxValidatorCompiler,
  type FastifyPluginAsyncTypebox,
} from '@fastify/type-provider-typebox';
import type { FastifyReply } from 'fastify';
import { rejectWithoutClientToken } from '../guards/rejectWithoutClientToken.ts';
import { logClientRequest } from '../log/logClientRequest.ts';
import { logClientRequestBody } from '../log/logClientRequestBody.ts';
import { buildUpstreamRequestOptions } from '../upstream/buildUpstreamRequestOptions.ts';
import { sendUpstreamRequest } from '../upstream/sendUpstreamRequest.ts';
import { rewriteAnthropicSystemMessages } from './rewriteAnthropicSystemMessages.ts';
import { isSystemMessageParam } from './typeGuards/isSystemMessageParam.ts';
import { CountTokensRouteSchema, type CountTokensRequest } from './schemas/CountTokensRoute.ts';
import { MessagesRouteSchema, type MessagesRequest } from './schemas/MessagesRoute.ts';

/**
 * The Anthropic API's routes used by Claude Code, forwarded to llama-server.
 * - register typebox validation
 * - register hooks for logging
 * - check the client's placeholder token
 * - register the routes
 */
export const anthropicRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.setValidatorCompiler(TypeBoxValidatorCompiler);
  app.addHook('onRequest', logClientRequest);
  app.addHook('preValidation', logClientRequestBody);
  app.addHook('onRequest', rejectWithoutClientToken);

  // routes
  app.post('/v1/messages', { schema: MessagesRouteSchema }, forwardMessages);
  app.post('/v1/messages/count_tokens', { schema: CountTokensRouteSchema }, forwardCountTokens);
};

/**
 * Forward anthropic API messages upstream
 */
async function forwardMessages(
  request: MessagesRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  return await forwardToUpstream(request, reply, '/v1/messages');
}

/**
 * Forward anthropic API count_tokens messages upstream
 */
async function forwardCountTokens(
  request: CountTokensRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  return await forwardToUpstream(request, reply, '/v1/messages/count_tokens');
}

/**
 * Forward either route's request upstream to the same path
 */
async function forwardToUpstream(
  request: MessagesRequest | CountTokensRequest,
  reply: FastifyReply,
  path: string,
): Promise<FastifyReply> {
  const { body } = request;
  const { config } = request.server;

  const rewrittenMessageCount = config.GATEWAY_REWRITE_SYSTEM_MESSAGES
    ? body.messages.filter(isSystemMessageParam).length
    : 0;

  const upstreamRequestBody = config.GATEWAY_REWRITE_SYSTEM_MESSAGES
    ? { ...body, messages: rewriteAnthropicSystemMessages(body.messages) }
    : body;

  const upstreamRequestOptions = buildUpstreamRequestOptions({
    host: config.UPSTREAM_HOST,
    port: config.UPSTREAM_PORT,
    key: config.UPSTREAM_KEY,
    method: 'POST',
    path,
    body: upstreamRequestBody,
  });

  request.log.debug(
    {
      path: upstreamRequestOptions.path,
      bytes: Buffer.byteLength(upstreamRequestOptions.body),
      model: body.model,
      messages: body.messages.length,
      rewrittenMessages: rewrittenMessageCount,
    },
    'upstream request',
  );

  if (rewrittenMessageCount > 0) {
    request.log.trace(
      { rewrittenMessages: rewrittenMessageCount, upstreamRequestBody },
      'upstream request body',
    );
  }

  return await sendUpstreamRequest(reply, upstreamRequestOptions);
}
