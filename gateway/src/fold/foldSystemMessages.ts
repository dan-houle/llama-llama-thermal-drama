// The fold rule (README.md explains why): each role "system" entry in
// `messages` becomes a user message in the same position, wrapped in
// <system-reminder> tags. Nothing moves, so earlier history renders the same
// on every request and the prompt cache stays valid. The input isn't modified.
import type { ContentBlock } from "./types/ContentBlock.ts";
import type { FoldResult } from "./types/FoldResult.ts";
import type { Message } from "./types/Message.ts";

const openTag = "<system-reminder>";
const closeTag = "</system-reminder>";

export function foldSystemMessages(messages: Message[]): FoldResult {
  const rewritten: Message[] = [];
  const folded: number[] = [];
  for (const [index, message] of messages.entries()) {
    if (message.role === "system" && isFoldable(message.content)) {
      folded.push(index);
      rewritten.push({
        ...message,
        role: "user",
        content: wrap(message.content),
      });
    } else {
      rewritten.push(message);
    }
  }
  return { messages: rewritten, folded };
}

function isFoldable(
  content: Message["content"],
): content is string | ContentBlock[] {
  return typeof content === "string" || Array.isArray(content);
}

function wrap(content: string | ContentBlock[]): string | ContentBlock[] {
  if (typeof content === "string") {
    if (content.trimStart().startsWith(openTag)) return content;
    const newline = content.endsWith("\n") ? "" : "\n";
    return `${openTag}\n${content}${newline}${closeTag}`;
  }
  const first = content[0];
  if (
    first?.type === "text" &&
    typeof first.text === "string" &&
    first.text.trimStart().startsWith(openTag)
  ) {
    return content;
  }
  return [
    { type: "text", text: `${openTag}\n` },
    ...content,
    { type: "text", text: `\n${closeTag}` },
  ];
}
