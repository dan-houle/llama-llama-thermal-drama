import { Type, type Static } from "typebox";
import { CacheControlEphemeralSchema } from "./CacheControlEphemeral.ts";

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#tool_union:tool
 */
export const ToolSchema = Type.Object(
  {
    type: Type.Optional(Type.Literal("custom")),
    input_schema: Type.Object({
      type: Type.Literal("object"),
      properties: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
      required: Type.Optional(Type.Array(Type.String())),
    }),
    name: Type.String({
      minLength: 1,
      maxLength: 128,
      pattern: "^[a-zA-Z0-9_-]{1,128}$",
    }),
    allowed_callers: Type.Optional(
      Type.Array(
        Type.Union([
          Type.Literal("direct"),
          // Type.Literal("code_execution_20250825"),
          // Type.Literal("code_execution_20260120"),
          // Type.Literal("code_execution_20260521"),
        ]),
      ),
    ),
    cache_control: Type.Optional(CacheControlEphemeralSchema),
    defer_loading: Type.Optional(Type.Boolean()),
    description: Type.Optional(Type.String()),
    eager_input_streaming: Type.Optional(Type.Boolean()),
    input_examples: Type.Optional(
      Type.Array(Type.Record(Type.String(), Type.Unknown())),
    ),
    strict: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);

export type Tool = Static<typeof ToolSchema>;
