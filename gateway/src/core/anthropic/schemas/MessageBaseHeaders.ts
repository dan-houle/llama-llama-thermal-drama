import { Type, type Static } from 'typebox';

const Digits = Type.String({ pattern: '^[0-9]+$' });

/**
 * Other headers are allowed, since none is sent upstream. Hono gives lowercase names and string
 * values, so a number is checked as digits.
 *
 * @see https://platform.claude.com/docs/en/api/versioning
 */
export const MessageBaseHeadersSchema = Type.Object({
  host: Type.String(),
  authorization: Type.Optional(Type.String()),
  'content-length': Type.Optional(Digits),
  'content-type': Type.Optional(Type.String()),
  'anthropic-version': Type.Literal('2023-06-01'),
  'anthropic-beta': Type.Optional(Type.String()),
  'x-claude-code-session-id': Type.Optional(Type.String()),
  'x-claude-code-prompt-id': Type.Optional(Type.String()),
  'x-claude-code-request-class': Type.Optional(
    Type.Union([
      Type.Literal('main'),
      Type.Literal('subagent'),
      Type.Literal('workflow'),
      Type.Literal('compaction'),
      Type.Literal('auxiliary'),
      Type.Literal('side_reply'),
    ]),
  ),
  'x-claude-code-prev-tool-durations': Type.Optional(Type.String()),
  'x-stainless-retry-count': Type.Optional(Digits),
});

export type MessageBaseHeaders = Static<typeof MessageBaseHeadersSchema>;
