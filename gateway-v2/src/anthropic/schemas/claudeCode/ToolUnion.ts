import { Type, type Static } from "typebox";
import { ToolSchema } from "./Tool.ts";

/**
 * @see: https://platform.claude.com/docs/en/api/typescript/messages#tool_union
 */
export const ToolUnionSchema = Type.Union([
  ToolSchema,
  // ToolBash20250124
  // CodeExecutionTool20250522
  // CodeExecutionTool20250825
  // CodeExecutionTool20260120
  // CodeExecutionTool20260521
  // BrowserToolset20260801
  // MemoryTool20250818
  // ComputerToolset20260801
  // ToolTextEditor20250124
  // ToolTextEditor20250429
  // ToolTextEditor20250728
  // WebSearchTool20250305
  // WebFetchTool20250910
  // WebSearchTool20260209
  // WebFetchTool20260209
  // WebFetchTool20260309
  // WebSearchTool20260318
  // WebFetchTool20260318
  // ToolSearchToolBm25_20251119
  // ToolSearchToolRegex20251119
]);

export type ToolUnion = Static<typeof ToolUnionSchema>;
