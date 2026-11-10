import { Type, type Static } from "typebox";

/**
 * The headers that the gateway reads for logging or routing, or anything
 * it forwards along to the backend.
 *
 * Extra headers are passed through, but will not be sent to the model
 * backend.
 *
 * These all need to be lowercase because node lowercases them before
 * they are read here.
 *
 * @see: https://platform.claude.com/docs/en/api/versioning
 */
export const MessageBaseHeadersSchema = Type.Object({
  host: Type.String(),
  authorization: Type.Optional(Type.String()),
  "content-length": Type.Optional(Type.Integer()),
  "content-type": Type.Optional(Type.String()),
  "anthropic-version": Type.Literal("2023-06-01"),
  "anthropic-beta": Type.Optional(Type.String()),
  "x-claude-code-session-id": Type.Optional(Type.String()),
  "x-claude-code-prompt-id": Type.Optional(Type.String()),
  "x-claude-code-request-class": Type.Optional(
    Type.Union([Type.Literal("main"), Type.Literal("auxiliary")]),
  ),
  "x-claude-code-prev-tool-durations": Type.Optional(Type.String()),
  "x-stainless-retry-count": Type.Optional(Type.Integer()),
});

export type MessageBaseHeaders = Static<typeof MessageBaseHeadersSchema>;
