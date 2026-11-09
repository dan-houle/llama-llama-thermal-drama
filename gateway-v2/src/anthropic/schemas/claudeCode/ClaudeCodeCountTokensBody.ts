import { Type, type Static } from "typebox";
import { ToolSchema } from "./Tool.ts";

// What Claude Code 2.1.316 sends to /v1/messages/count_tokens:
// anthropicSchemas.ts's CountTokensBody, with only the fields and forms seen
// in its requests. /context counts each part of the context as one user
// message of text, and the tools with a placeholder message. A request with
// anything else gets a 400, as for ClaudeCodeMessagesBody.
export const ClaudeCodeCountTokensBody = Type.Object(
  {
    messages: Type.Array(
      Type.Object(
        { content: Type.String(), role: Type.Literal("user") },
        { additionalProperties: false },
      ),
    ),
    // The docs' Model: Anthropic's model names or any other string.
    model: Type.String(),
    tools: Type.Optional(Type.Array(ToolSchema)),
  },
  { additionalProperties: false },
);

export type ClaudeCodeCountTokensBody = Static<
  typeof ClaudeCodeCountTokensBody
>;
