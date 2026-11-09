import type { ContentBlock } from "./types/ContentBlock.ts";
import type { FoldedRequest } from "./types/FoldedRequest.ts";
import type { Message } from "./types/Message.ts";

const openTag = "<system-reminder>";
const closeTag = "</system-reminder>";

// Folds system entries where they are, never moving one, so earlier history
// renders the same and the prompt cache stays valid. README.md explains why.
export function foldRequestBody(body: unknown): FoldedRequest | null {
  // A malformed body is left for llama-server to reject.
  if (typeof body !== "object" || body === null) return null;
  const { messages } = body as { messages?: unknown };
  if (!Array.isArray(messages) || !messages.every(isMessage)) return null;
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
  if (folded.length === 0) return null;
  return { body: { ...body, messages: rewritten }, folded };
}

function isMessage(value: unknown): value is Message {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { role?: unknown }).role === "string"
  );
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
