import type {
  AssistantMessageParam,
  MessageParam,
  SystemMessageParam,
  UserMessageParam,
} from "./schemas/MessageParam.ts";
import { isSystemMessageParam } from "./typeGuards/isSystemMessageParam.ts";
import type { TextBlockParam } from "./schemas/TextBlockParam.ts";
import { isTextBlockSystemMessageContent } from "./typeGuards/isTextBlockSystemMessageContent.ts";

const openTag = "<system-reminder>";
const closeTag = "</system-reminder>";

/**
 * Qwen templates only allow system messages at the start of the prompt, and
 * MessageCreateParams.system is rendered there by llama-server. llama-server
 * includes all messages in the prompt in order, so the Qwen template fails
 * validation. This function rewrites all SystemMessageParam messages as
 * UserMessageParam, wrapping the content in system-reminder tags.
 */
export function rewriteAnthropicSystemMessages(
  messages: MessageParam[],
): Array<UserMessageParam | AssistantMessageParam> {
  return messages.map((message) =>
    isSystemMessageParam(message) ? buildUserSystemReminder(message) : message,
  );
}

function buildUserSystemReminder(
  message: SystemMessageParam,
): UserMessageParam {
  const { content } = message;
  if (isTextBlockSystemMessageContent(content)) {
    return { role: "user", content: wrapTextBlocksInReminderTags(content) };
  }
  return { role: "user", content: wrapStringInReminderTags(content) };
}

function wrapTextBlocksInReminderTags(
  blocks: TextBlockParam[],
): TextBlockParam[] {
  if (blocks[0]?.text.trimStart().startsWith(openTag)) return blocks;
  // Separate blocks, so each block's cache_control stays where it was.
  return [
    { type: "text", text: `${openTag}\n` },
    ...blocks,
    { type: "text", text: `\n${closeTag}` },
  ];
}

function wrapStringInReminderTags(text: string): string {
  if (text.trimStart().startsWith(openTag)) return text;
  const newline = text.endsWith("\n") ? "" : "\n";
  return `${openTag}\n${text}${newline}${closeTag}`;
}
