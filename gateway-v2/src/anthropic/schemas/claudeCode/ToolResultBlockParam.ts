import { Type, type Static } from "typebox";
import { CacheControlEphemeralSchema } from "./CacheControlEphemeral.ts";
import { TextBlockParamSchema } from "./TextBlockParam.ts";

const ToolReferenceBlockParam = Type.Object(
  {
    type: Type.Literal("tool_reference"),
    tool_name: Type.String({
      minLength: 1,
      maxLength: 256,
      pattern: "^[a-zA-Z0-9_-]{1,256}$",
    }),
    cache_control: Type.Optional(CacheControlEphemeralSchema),
  },
  { additionalProperties: false },
);

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#content_block_param:tool_result_block_param
 */
export const ToolResultBlockParamSchema = Type.Object(
  {
    type: Type.Literal("tool_result"),
    tool_use_id: Type.String({ pattern: "^[a-zA-Z0-9_-]+$" }),
    cache_control: Type.Optional(CacheControlEphemeralSchema),
    content: Type.Optional(
      Type.Union([
        Type.String(),
        Type.Array(
          Type.Union([
            TextBlockParamSchema,
            // ImageBlockParam
            // SearchResultBlockParam
            // DocumentBlockParam
            ToolReferenceBlockParam,
            // BrowserStateBlockParam
          ]),
        ),
      ]),
    ),
    is_error: Type.Optional(Type.Boolean()),
    toolset_name: Type.Optional(
      Type.String({
        pattern: "^[a-zA-Z0-9_-]+$",
        minLength: 1,
        maxLength: 64,
      }),
    ),
  },
  { additionalProperties: false },
);

export type ToolResultBlockParam = Static<typeof ToolResultBlockParamSchema>;
