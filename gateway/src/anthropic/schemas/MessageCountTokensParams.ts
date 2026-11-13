import { Type, type Static } from 'typebox';
import { ToolSchema } from './Tool.ts';
import { MessageParamSchema } from './MessageParam.ts';
import { TextBlockParamSchema } from './TextBlockParam.ts';

/**
 * The API's schema, cut down to what Claude Code sessions here send. Anything else gets 400.
 *
 * @see https://platform.claude.com/docs/en/api/typescript/messages/count_tokens
 */
export const MessageCountTokensParamsSchema = Type.Object(
  {
    messages: Type.Array(MessageParamSchema),
    model: Type.String(),
    system: Type.Optional(Type.Union([Type.String(), Type.Array(TextBlockParamSchema)])),
    tools: Type.Optional(Type.Array(ToolSchema)),
  },
  { additionalProperties: false },
);

export type MessageCountTokensParams = Static<typeof MessageCountTokensParamsSchema>;
