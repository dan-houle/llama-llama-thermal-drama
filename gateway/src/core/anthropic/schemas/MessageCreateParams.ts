import { Type, type Static } from 'typebox';
import { MetadataSchema } from './Metadata.ts';
import { TextBlockParamSchema } from './TextBlockParam.ts';
import { MessageParamSchema } from './MessageParam.ts';
import { ToolSchema } from './Tool.ts';

/**
 * The API's schema, cut down to what Claude Code sessions here send. Anything else, server tools
 * included, gets 400.
 *
 * These other properties are available in the schema, but Claude Code does not send them with our
 * current config:
 * - cache_control
 * - container
 * - diagnostics
 * - inference_geo
 * - output_config
 * - service_tier
 * - speed
 * - stop_sequences
 * - thinking
 * - tool_choice
 *
 * `tools` actually supports several different tools, listed below. None of these tools are
 * supported by our local backend:
 * - ToolBash20250124
 * - CodeExecutionTool20250522
 * - CodeExecutionTool20250825
 * - CodeExecutionTool20260120
 * - CodeExecutionTool20260521
 * - BrowserToolset20260801
 * - MemoryTool20250818
 * - ComputerToolset20260801
 * - ToolTextEditor20250124
 * - ToolTextEditor20250429
 * - ToolTextEditor20250728
 * - WebSearchTool20250305
 * - WebFetchTool20250910
 * - WebSearchTool20260209
 * - WebFetchTool20260209
 * - WebFetchTool20260309
 * - WebSearchTool20260318
 * - WebFetchTool20260318
 * - ToolSearchToolBm25_20251119
 * - ToolSearchToolRegex20251119
 *
 * @see https://platform.claude.com/docs/en/api/typescript/messages/create
 */
export const MessageCreateParamsSchema = Type.Object(
  {
    max_tokens: Type.Integer({ minimum: 1 }),
    messages: Type.Array(MessageParamSchema),
    model: Type.String(),
    metadata: Type.Optional(MetadataSchema),
    stream: Type.Optional(Type.Boolean()),
    system: Type.Optional(Type.Union([Type.String(), Type.Array(TextBlockParamSchema)])),
    tools: Type.Optional(Type.Array(ToolSchema)),
  },
  { additionalProperties: false },
);

export type MessageCreateParams = Static<typeof MessageCreateParamsSchema>;
