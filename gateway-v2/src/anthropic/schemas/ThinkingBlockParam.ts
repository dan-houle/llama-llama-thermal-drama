import { Type, type Static } from 'typebox';

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#content_block_param:thinking_block_param
 */
export const ThinkingBlockParamSchema = Type.Object(
  {
    type: Type.Literal('thinking'),
    signature: Type.String(),
    thinking: Type.String(),
  },
  { additionalProperties: false },
);

export type ThinkingBlockParam = Static<typeof ThinkingBlockParamSchema>;
