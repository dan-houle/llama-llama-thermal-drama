import type { Message } from "./Message.ts";

export type FoldedRequest = {
  readonly body: {
    readonly messages: Message[];
    readonly [key: string]: unknown;
  };
  readonly folded: number[]; // indexes of the folded messages
};
