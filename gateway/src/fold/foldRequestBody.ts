import { foldSystemMessages } from "./foldSystemMessages.ts";
import { isMessage } from "./isMessage.ts";
import type { FoldedRequest } from "./types/FoldedRequest.ts";

// A Messages request's parsed body with the fold rule applied, count_tokens
// included, or null when there's nothing to fold. A malformed `messages` is
// left for llama-server to reject.
export function foldRequestBody(
  method: string,
  path: string,
  body: unknown,
): FoldedRequest | null {
  if (method !== "POST" || !path.startsWith("/v1/messages")) return null;
  if (typeof body !== "object" || body === null) return null;
  const { messages } = body as { messages?: unknown };
  if (!Array.isArray(messages) || !messages.every(isMessage)) return null;
  const result = foldSystemMessages(messages);
  if (result.folded.length === 0) return null;
  return {
    body: { ...body, messages: result.messages },
    folded: result.folded,
  };
}
