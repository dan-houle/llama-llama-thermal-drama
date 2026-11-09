import type { FastifyRequest } from "fastify";
import {
  TypeBoxValidatorCompiler,
  type FastifyPluginAsyncTypebox,
} from "@fastify/type-provider-typebox";
import { ClaudeCodeCountTokensBody } from "./schemas/claudeCode/ClaudeCodeCountTokensBody.ts";
import { MessageCreateParamsSchema } from "./schemas/claudeCode/MessageCreateParams.ts";
import { MessagesQuery } from "./schemas/MessagesQuery.ts";

// The Anthropic API's routes, taking only what Claude Code sends. buildApp
// registers them under /anthropic.
export const anthropicRoutes: FastifyPluginAsyncTypebox = async (app) => {
  // TypeBox checks the schemas. Fastify's default, ajv, would drop unknown
  // query parameters rather than refuse them.
  app.setValidatorCompiler(TypeBoxValidatorCompiler);
  app.post(
    "/v1/messages",
    { schema: { querystring: MessagesQuery, body: MessageCreateParamsSchema } },
    echoBody,
  );
  app.post(
    "/v1/messages/count_tokens",
    {
      schema: { querystring: MessagesQuery, body: ClaudeCodeCountTokensBody },
    },
    echoBody,
  );
};

// A placeholder until requests are forwarded.
async function echoBody(request: FastifyRequest): Promise<unknown> {
  return request.body;
}
