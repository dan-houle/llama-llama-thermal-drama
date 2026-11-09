import { Type, type Static } from "typebox";
import { TextBlockParamSchema } from "./TextBlockParam.ts";
import { ThinkingBlockParamSchema } from "./ThinkingBlockParam.ts";
import { ToolUseBlockParamSchema } from "./ToolUseBlockParam.ts";
import { ToolResultBlockParamSchema } from "./ToolResultBlockParam.ts";

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#content_block_param
 *
 * These other content blocks are also supported but aren't sent by Claude Code
 * with our current configs, and llama-server wouldn't know what to do with
 * them:
 * - ImageBlockParam
 * - DocumentBlockParam
 * - SearchResultBlockParam
 * - RedactedThinkingBlockParam
 * - ServerToolUseBlockParam
 * - WebSearchToolResultBlockParam
 * - WebFetchToolResultBlockParam
 * - CodeExecutionToolResultBlockParam
 * - BashCodeExecutionToolResultBlockParam
 * - TextEditorCodeExecutionToolResultBlockParam
 * - ToolSearchToolResultBlockParam
 * - ContainerUploadBlockParam
 */
export const ContentBlockParamSchema = Type.Union([
  TextBlockParamSchema,
  ThinkingBlockParamSchema,
  ToolUseBlockParamSchema,
  ToolResultBlockParamSchema,
]);

export type ContentBlockParam = Static<typeof ContentBlockParamSchema>;
