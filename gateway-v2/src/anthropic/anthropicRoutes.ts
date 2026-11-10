import {
  TypeBoxValidatorCompiler,
  type FastifyPluginAsyncTypebox,
} from "@fastify/type-provider-typebox";
import { CountTokensRouteSchema } from "./schemas/CountTokensRoute.ts";
import {
  MessagesRouteSchema,
  type MessagesRequest,
} from "./schemas/MessagesRoute.ts";
import type { FastifyRequest } from "fastify";

/**
 * The Anthropic API's routes used by Claude Code.
 *
 * buildApp() registers them under /anthropic
 */
export const anthropicRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.setValidatorCompiler(TypeBoxValidatorCompiler);
  app.post(
    "/v1/messages",
    { schema: MessagesRouteSchema },
    handleMessagesRequest,
  );
  app.post(
    "/v1/messages/count_tokens",
    { schema: CountTokensRouteSchema },
    echoBody,
  );
};

// A placeholder until requests are forwarded: echoes the body.
async function handleMessagesRequest(
  request: MessagesRequest,
): Promise<MessagesRequest["body"]> {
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
  return body;
}

// A placeholder until requests are forwarded. Both routes use it, so it takes
// only the headers they share.
async function echoBody(request: FastifyRequest): Promise<unknown> {
  return request.body;
}
