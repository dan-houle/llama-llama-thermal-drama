import { Type, type Static } from "typebox";
import { ToolSchema } from "./Tool.ts";
import { MessageParamSchema } from "./MessageParam.ts";
import { TextBlockParamSchema } from "./TextBlockParam.ts";

/**
 *
 * These other properties are available in the schema, but Claude Code does not
 * send them with our current config:
 * - cache_control
 * - output_config
 * - speed
 * - thinking
 * - tool_choice
 * - user_profile_id
 * - workspace_id
 *
 * @see: https://platform.claude.com/docs/en/api/typescript/messages/count_tokens
 */
export const MessageCountTokensParamsSchema = Type.Object(
  {
    messages: Type.Array(MessageParamSchema),
    model: Type.String(),
    system: Type.Optional(
      Type.Union([Type.String(), Type.Array(TextBlockParamSchema)]),
    ),
    tools: Type.Optional(Type.Array(ToolSchema)),
  },
  { additionalProperties: false },
);

export type MessageCountTokensParams = Static<
  typeof MessageCountTokensParamsSchema
>;
