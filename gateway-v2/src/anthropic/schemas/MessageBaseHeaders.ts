import { Type, type Static } from 'typebox';

/**
 * The headers the gateway checks or logs. Others are allowed, but no client header is sent
 * upstream. Names are lowercase, as Node gives them.
 *
 * @see: https://platform.claude.com/docs/en/api/versioning
 */
export const MessageBaseHeadersSchema = Type.Object({
  host: Type.String(),
  authorization: Type.Optional(Type.String()),
  'content-length': Type.Optional(Type.Integer()),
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
  'x-stainless-retry-count': Type.Optional(Type.Integer()),
});

export type MessageBaseHeaders = Static<typeof MessageBaseHeadersSchema>;
