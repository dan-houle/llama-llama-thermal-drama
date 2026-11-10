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
  return request.body;
}

// A placeholder until requests are forwarded. Both routes use it, so it takes
// only the headers they share.
async function echoBody(request: FastifyRequest): Promise<unknown> {
  return request.body;
}
