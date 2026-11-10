import {
  TypeBoxValidatorCompiler,
  type FastifyPluginAsyncTypebox,
} from "@fastify/type-provider-typebox";
import type { FastifyReply } from "fastify";
import { rejectWithoutClientToken } from "../guards/rejectWithoutClientToken.ts";
import { buildUpstreamRequestOptions } from "../upstream/buildUpstreamRequestOptions.ts";
import { sendUpstreamRequest } from "../upstream/sendUpstreamRequest.ts";
import { rewriteAnthropicSystemMessages } from "./rewriteAnthropicSystemMessages.ts";
import {
  CountTokensRouteSchema,
  type CountTokensRequest,
} from "./schemas/CountTokensRoute.ts";
import {
  MessagesRouteSchema,
  type MessagesRequest,
} from "./schemas/MessagesRoute.ts";

/**
 * The Anthropic API's routes used by Claude Code, forwarded to llama-server.
 *
 * buildApp() registers them under /anthropic, and decorates the app with the
 * config they use.
 */
export const anthropicRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.setValidatorCompiler(TypeBoxValidatorCompiler);

  app.addHook("onRequest", rejectWithoutClientToken);

  app.post("/v1/messages", { schema: MessagesRouteSchema }, forwardMessages);

  app.post(
    "/v1/messages/count_tokens",
    { schema: CountTokensRouteSchema },
    forwardCountTokens,
  );
};

async function forwardMessages(
  request: MessagesRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const { body, headers } = request;
  // Counts and IDs only: the messages hold code and prompts.
  request.log.debug(
    {
      hasAuthorization: headers.authorization !== undefined,
      hasXApiKey: headers["x-api-key"] !== undefined,
      sessionId: headers["x-claude-code-session-id"],
      promptId: headers["x-claude-code-prompt-id"],
      model: body.model,
      requestClass: headers["x-claude-code-request-class"],
      messages: body.messages.length,
      retryCount: headers["x-stainless-retry-count"],
    },
    "messages request",
  );

  const { UPSTREAM_HOST, UPSTREAM_PORT, UPSTREAM_KEY } = request.server.config;
  const options = buildUpstreamRequestOptions({
    host: UPSTREAM_HOST,
    port: UPSTREAM_PORT,
    key: UPSTREAM_KEY,
    path: "/v1/messages",
    body: request.server.config.GATEWAY_REWRITE_SYSTEM_MESSAGES
      ? {
          ...body,
          messages: rewriteAnthropicSystemMessages(body.messages),
        }
      : body,
  });
  return await sendUpstreamRequest(reply, options);
}

async function forwardCountTokens(
  request: CountTokensRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const { body } = request;
  const { UPSTREAM_HOST, UPSTREAM_PORT, UPSTREAM_KEY } = request.server.config;
  const options = buildUpstreamRequestOptions({
    host: UPSTREAM_HOST,
    port: UPSTREAM_PORT,
    key: UPSTREAM_KEY,
    path: "/v1/messages/count_tokens",
    body: request.server.config.GATEWAY_REWRITE_SYSTEM_MESSAGES
      ? {
          ...body,
          messages: rewriteAnthropicSystemMessages(body.messages),
        }
      : body,
  });
  return await sendUpstreamRequest(reply, options);
}
