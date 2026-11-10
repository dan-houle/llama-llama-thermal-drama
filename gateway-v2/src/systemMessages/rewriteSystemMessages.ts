import type { MessageCreateParams } from "../anthropic/schemas/MessageCreateParams.ts";

/**
 * Rewrite client system messages as system reminders if they arrive
 * after the first user message.
 *
 * @todo: implement this
 */
export function rewriteSystemMessages(
  body: MessageCreateParams,
): MessageCreateParams {
  return body;
}
