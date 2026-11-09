import type { FastifyRequest } from "fastify";
import {
  TypeBoxValidatorCompiler,
  type FastifyPluginAsyncTypebox,
} from "@fastify/type-provider-typebox";
import { MessageCountTokensParamsSchema } from "./schemas/claudeCode/ClaudeCodeCountTokensBody.ts";
import { MessageCreateParamsSchema } from "./schemas/claudeCode/MessageCreateParams.ts";
import { MessageBaseQuerySchema } from "./schemas/MessageCreateQuery.ts";

// The Anthropic API's routes used by Claude  buildApp
// registers them under /anthropic.

/**
 * The Anthropic API's routes used by Claude Code
 *
 * buildApp registers them under /anthropic
 * @param app
 */
export const anthropicRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.setValidatorCompiler(TypeBoxValidatorCompiler);
  app.post(
    "/v1/messages",
    {
      schema: {
        querystring: MessageBaseQuerySchema,
        body: MessageCreateParamsSchema,
      },
    },
    echoBody,
  );
  app.post(
    "/v1/messages/count_tokens",
    {
      schema: {
        querystring: MessageBaseQuerySchema,
        body: MessageCountTokensParamsSchema,
      },
    },
    echoBody,
  );
};

// A placeholder until requests are forwarded.
async function echoBody(request: FastifyRequest): Promise<unknown> {
  return request.body;
}
