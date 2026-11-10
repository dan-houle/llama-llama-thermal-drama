import type {
  MessageParam,
  SystemMessageParam,
} from "../schemas/MessageParam.ts";

export function isSystemMessageParam(
  message: MessageParam,
): message is SystemMessageParam {
  return message.role === "system";
}
