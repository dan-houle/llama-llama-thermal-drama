import type { Message } from "./Message.ts";

export type SystemMessageRewrite = {
  readonly body: {
    readonly messages: Message[];
    readonly [key: string]: unknown;
  };
  readonly rewrittenIndexes: number[];
};
