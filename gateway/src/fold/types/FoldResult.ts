import type { Message } from "./Message.ts";

export type FoldResult = {
  readonly messages: Message[];
  readonly folded: number[]; // the indexes of the entries it folded
};
