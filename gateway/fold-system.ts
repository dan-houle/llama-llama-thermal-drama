// The fold rule (README.md explains why): each role "system" entry inside
// `messages` becomes a user message in the same position, wrapped in
// <system-reminder> tags, the way Claude Code formats reminders for older
// models. Nothing is merged or moved, so earlier history renders identically
// on every request and the server's prompt cache stays valid. Entries whose
// content is neither text nor blocks are left as they are.

export type ContentBlock = { type: string; text?: string; [key: string]: unknown };
export type Message = {
  role: string;
  content?: string | ContentBlock[];
  [key: string]: unknown;
};

// True for an object with a string role. The gateway checks each entry of an
// incoming body with this before folding.
export function isMessage(value: unknown): value is Message {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { role?: unknown }).role === "string"
  );
}

const openTag = "<system-reminder>";
const closeTag = "</system-reminder>";

// Returns the rewritten messages and the indexes of the entries it converted.
// The input is not modified.
export function foldSystemMessages(messages: Message[]): {
  messages: Message[];
  folded: number[];
} {
  const folded: number[] = [];
  const rewritten = messages.map((message, index) => {
    if (message.role !== "system" || !isFoldable(message.content)) {
      return message;
    }
    folded.push(index);
    return { ...message, role: "user", content: wrap(message.content) };
  });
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
  if (first?.type === "text" && first.text?.trimStart().startsWith(openTag)) {
    return content;
  }
  return [
    { type: "text", text: `${openTag}\n` },
    ...content,
    { type: "text", text: `\n${closeTag}` },
  ];
}
