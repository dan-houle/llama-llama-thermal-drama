import type { ContentBlock } from "./ContentBlock.ts";

export type Message = {
  role: string;
  content?: string | ContentBlock[];
  [key: string]: unknown;
};
