import { Type, type Static } from 'typebox';
import { ContentBlockParamSchema } from './ContentBlockParam.ts';

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#message_content_param
 */
export const MessageContentParamSchema = Type.Union([
  Type.String(),
  Type.Array(ContentBlockParamSchema),
]);

export type MessageContentParam = Static<typeof MessageContentParamSchema>;
