import type { ContentBlock } from "./ContentBlock.ts";

export type Message = {
  readonly role: string;
  readonly content?: string | ContentBlock[];
  readonly [key: string]: unknown;
};
