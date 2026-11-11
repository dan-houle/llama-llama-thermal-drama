import type { ContentBlock } from "./types/ContentBlock.ts";
import type { Message } from "./types/Message.ts";
import type { SystemMessageRewrite } from "./types/SystemMessageRewrite.ts";

const reminderOpenTag = "<system-reminder>";
const reminderCloseTag = "</system-reminder>";

// Rewrites system entries where they are, never moving one, so earlier
// history renders the same and the prompt cache stays valid. README.md
// explains why.
export function rewriteSystemMessagesAsUserReminders(
  body: unknown,
): SystemMessageRewrite | null {
  // A malformed body is left for llama-server to reject.
  if (typeof body !== "object" || body === null) return null;
  const { messages } = body as { messages?: unknown };
  if (!Array.isArray(messages) || !messages.every(isMessage)) return null;
  const rewritten: Message[] = [];
  const rewrittenIndexes: number[] = [];
  for (const [index, message] of messages.entries()) {
    if (message.role === "system" && hasTextOrBlocks(message.content)) {
      rewrittenIndexes.push(index);
      rewritten.push({
        ...message,
        role: "user",
        content: wrapInReminderTags(message.content),
      });
    } else {
      rewritten.push(message);
    }
  }
  if (rewrittenIndexes.length === 0) return null;
  return { body: { ...body, messages: rewritten }, rewrittenIndexes };
}

function isMessage(value: unknown): value is Message {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { role?: unknown }).role === "string"
  );
}

function hasTextOrBlocks(
  content: Message["content"],
): content is string | ContentBlock[] {
  return typeof content === "string" || Array.isArray(content);
}

function wrapInReminderTags(
  content: string | ContentBlock[],
): string | ContentBlock[] {
  if (typeof content === "string") {
    if (content.trimStart().startsWith(reminderOpenTag)) return content;
    const newline = content.endsWith("\n") ? "" : "\n";
    return `${reminderOpenTag}\n${content}${newline}${reminderCloseTag}`;
  }
  const first = content[0];
  if (
    first?.type === "text" &&
    typeof first.text === "string" &&
    first.text.trimStart().startsWith(reminderOpenTag)
  ) {
    return content;
  }
  return [
    { type: "text", text: `${reminderOpenTag}\n` },
    ...content,
    { type: "text", text: `\n${reminderCloseTag}` },
  ];
}
