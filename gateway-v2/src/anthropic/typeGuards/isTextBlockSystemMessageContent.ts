import type { SystemMessageParam } from "../schemas/MessageParam.ts";
import type { TextBlockParam } from "../schemas/TextBlockParam.ts";

export function isTextBlockSystemMessageContent(
  content: SystemMessageParam["content"],
): content is TextBlockParam[] {
  return Array.isArray(content);
}
