export type ContentBlock = {
  readonly type: string;
  readonly text?: string;
  readonly [key: string]: unknown;
};
