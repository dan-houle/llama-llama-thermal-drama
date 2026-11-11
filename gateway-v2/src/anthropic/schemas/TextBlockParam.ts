import { Type, type Static } from 'typebox';
import { CacheControlEphemeralSchema } from './CacheControlEphemeral.ts';

/**
 * `citations` is also available in this schema but our current model backend
 * implementation would never have them available.
 *
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#text_block_param
 */
export const TextBlockParamSchema = Type.Object(
  {
    type: Type.Literal('text'),
    text: Type.String({ minLength: 1 }),
    cache_control: Type.Optional(CacheControlEphemeralSchema),
  },
  { additionalProperties: false },
);

export type TextBlockParam = Static<typeof TextBlockParamSchema>;
