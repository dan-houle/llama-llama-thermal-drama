import { Type, type Static } from "typebox";
import { MetadataSchema } from "./Metadata.ts";
import { TextBlockParamSchema } from "./TextBlockParam.ts";
import { MessageParamSchema } from "./MessageParam.ts";
import { ToolUnionSchema } from "./ToolUnion.ts";

/**
 * Schema adapted from the claude docs based on what we actually see from
 * Claude Code Sessions
 *
 * @see: https://platform.claude.com/docs/en/api/typescript/messages/create
 */
export const MessageCreateParamsSchema = Type.Object(
  {
    max_tokens: Type.Number({ minimum: 0 }),
    messages: Type.Array(MessageParamSchema),
    model: Type.String(),
    // cache_control
    // container
    // diagnostics
    // inference_geo
    metadata: Type.Optional(MetadataSchema),
    // output_config
    // service_tier
    // speed
    // stop_sequences
    stream: Type.Optional(Type.Boolean()),
    system: Type.Optional(
      Type.Union([Type.String(), Type.Array(TextBlockParamSchema)]),
    ),
    // thinking
    // tool_choice
    tools: Type.Optional(Type.Array(ToolUnionSchema)),
    // user_profile_id
    // workspace_id
  },
  { additionalProperties: false },
);

export type MessageCreateParams = Static<typeof MessageCreateParamsSchema>;
