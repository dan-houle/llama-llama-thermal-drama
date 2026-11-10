import {
  TypeBoxValidatorCompiler,
  type FastifyPluginAsyncTypebox,
} from "@fastify/type-provider-typebox";
import type { FastifyReply } from "fastify";
import { rejectWithoutClientToken } from "../guards/rejectWithoutClientToken.ts";
import { buildUpstreamRequestOptions } from "../upstream/buildUpstreamRequestOptions.ts";
import { sendUpstreamRequest } from "../upstream/sendUpstreamRequest.ts";
import { rewriteSystemMessages } from "../systemMessages/rewriteSystemMessages.ts";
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
 * clientToken and upstream they use.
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
  const options = buildUpstreamRequestOptions({
    upstream: request.server.upstream,
    path: "/v1/messages",
    body: rewriteSystemMessages(body),
  });
  return await sendUpstreamRequest(reply, options);
}

async function forwardCountTokens(
  request: CountTokensRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const options = buildUpstreamRequestOptions({
    upstream: request.server.upstream,
    path: "/v1/messages/count_tokens",
    body: request.body,
  });
  return await sendUpstreamRequest(reply, options);
}
