import { Type, type Static } from 'typebox';
import { CacheControlEphemeralSchema } from './CacheControlEphemeral.ts';

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#content_block_param:tool_use_block_param
 */
export const ToolUseBlockParamSchema = Type.Object(
  {
    type: Type.Literal('tool_use'),
    id: Type.String({ pattern: '^[a-zA-Z0-9_-]+$' }),
    input: Type.Record(Type.String(), Type.Unknown()),
    name: Type.String({ minLength: 1, maxLength: 200 }),
    cache_control: Type.Optional(CacheControlEphemeralSchema),
    caller: Type.Optional(
      Type.Object(
        {
          // The schema supports other server-side callers, but our local model
          // backend doesn't support this.
          type: Type.Literal('direct'),
        },
        { additionalProperties: false },
      ),
    ),
    toolset_name: Type.Optional(
      Type.String({
        pattern: '^[a-zA-Z0-9_-]+$',
        minLength: 1,
        maxLength: 64,
      }),
    ),
  },
  { additionalProperties: false },
);

export type ToolUseBlockParam = Static<typeof ToolUseBlockParamSchema>;
