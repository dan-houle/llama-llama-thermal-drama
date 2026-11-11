import { Type, type Static } from 'typebox';
import { MessageContentParamSchema } from './MessageContentParam.ts';
import { TextBlockParamSchema } from './TextBlockParam.ts';

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#user_message_param
 */
const UserMessageParamSchema = Type.Object(
  {
    content: MessageContentParamSchema,
    role: Type.Literal('user'),
  },
  { additionalProperties: false },
);

export type UserMessageParam = Static<typeof UserMessageParamSchema>;

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#assistant_message_param
 */
const AssistantMessageParamSchema = Type.Object(
  {
    content: MessageContentParamSchema,
    role: Type.Literal('assistant'),
  },
  { additionalProperties: false },
);

export type AssistantMessageParam = Static<typeof AssistantMessageParamSchema>;

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#system_message_param
 */
const SystemMessageParamSchema = Type.Object(
  {
    content: Type.Union([Type.String(), Type.Array(TextBlockParamSchema)]),
    role: Type.Literal('system'),
  },
  { additionalProperties: false },
);

export type SystemMessageParam = Static<typeof SystemMessageParamSchema>;

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#message_param
 */
export const MessageParamSchema = Type.Union([
  UserMessageParamSchema,
  AssistantMessageParamSchema,
  SystemMessageParamSchema,
]);

export type MessageParam = Static<typeof MessageParamSchema>;
