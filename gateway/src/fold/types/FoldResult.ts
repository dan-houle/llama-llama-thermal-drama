import type { Message } from "./Message.ts";

export type FoldResult = {
  messages: Message[];
  folded: number[]; // the indexes of the entries it folded
};
