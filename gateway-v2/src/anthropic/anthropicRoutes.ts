import {
  TypeBoxValidatorCompiler,
  type FastifyPluginAsyncTypebox,
} from '@fastify/type-provider-typebox';
import type { FastifyReply } from 'fastify';
import { rejectWithoutClientToken } from '../guards/rejectWithoutClientToken.ts';
import { logClientRequestBody } from '../log/logClientRequestBody.ts';
import { buildUpstreamRequestOptions } from '../upstream/buildUpstreamRequestOptions.ts';
import { sendUpstreamRequest } from '../upstream/sendUpstreamRequest.ts';
import { rewriteAnthropicSystemMessages } from './rewriteAnthropicSystemMessages.ts';
import { isSystemMessageParam } from './typeGuards/isSystemMessageParam.ts';
import { CountTokensRouteSchema, type CountTokensRequest } from './schemas/CountTokensRoute.ts';
import { MessagesRouteSchema, type MessagesRequest } from './schemas/MessagesRoute.ts';

// The Anthropic API's routes that Claude Code uses, each forwarded to llama-server's route of the
// same path.
export const anthropicRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.setValidatorCompiler(TypeBoxValidatorCompiler);
  app.addHook('onRequest', rejectWithoutClientToken);
  // log the body (at trace) with a preValidation hook for debugging validation errors.
  app.addHook('preValidation', logClientRequestBody);

  app.post('/v1/messages', { schema: MessagesRouteSchema }, forwardMessages);
  app.post('/v1/messages/count_tokens', { schema: CountTokensRouteSchema }, forwardCountTokens);
};

async function forwardMessages(
  request: MessagesRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  return await forwardToUpstream(request, reply, '/v1/messages');
}

async function forwardCountTokens(
  request: CountTokensRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  return await forwardToUpstream(request, reply, '/v1/messages/count_tokens');
}

/*
 * Both of the messages routes require the same system messages rewrite and request options, so
 * we use this common function. If we add more routes this may need refactoring.
 */
async function forwardToUpstream(
  request: MessagesRequest | CountTokensRequest,
  reply: FastifyReply,
  path: string,
): Promise<FastifyReply> {
  const { body } = request;
  const { config } = request.server;

  let upstreamRequestBody = body;
  let rewrittenMessageCount = 0;

  if (config.GATEWAY_REWRITE_SYSTEM_MESSAGES) {
    upstreamRequestBody = { ...body, messages: rewriteAnthropicSystemMessages(body.messages) };
    rewrittenMessageCount = body.messages.filter(isSystemMessageParam).length;
  }

  const upstreamRequestOptions = buildUpstreamRequestOptions({
    host: config.UPSTREAM_HOST,
    port: config.UPSTREAM_PORT,
    key: config.UPSTREAM_API_KEY,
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
