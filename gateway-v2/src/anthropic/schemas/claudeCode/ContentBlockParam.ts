import { Type, type Static } from "typebox";
import { TextBlockParamSchema } from "./TextBlockParam.ts";
import { ThinkingBlockParamSchema } from "./ThinkingBlockParam.ts";
import { ToolUseBlockParamSchema } from "./ToolUseBlockParam.ts";
import { ToolResultBlockParamSchema } from "./ToolResultBlockParam.ts";

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#content_block_param
 */
export const ContentBlockParamSchema = Type.Union([
  TextBlockParamSchema,
  // ImageBlockParam
  // DocumentBlockParam
  // SearchResultBlockParam
  ThinkingBlockParamSchema,
  // RedactedThinkingBlockParam
  ToolUseBlockParamSchema,
  ToolResultBlockParamSchema,
  // ServerToolUseBlockParam
  // WebSearchToolResultBlockParam
  // WebFetchToolResultBlockParam
  // CodeExecutionToolResultBlockParam
  // BashCodeExecutionToolResultBlockParam
  // TextEditorCodeExecutionToolResultBlockParam
  // ToolSearchToolResultBlockParam
  // ContainerUploadBlockParam
]); // add the rest here

export type ContentBlockParam = Static<typeof ContentBlockParamSchema>;
