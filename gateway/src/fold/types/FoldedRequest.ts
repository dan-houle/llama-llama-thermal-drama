export type FoldedRequest = {
  readonly body: Record<string, unknown>; // the request body, with messages folded
  readonly folded: number[]; // the indexes of the entries it folded
};
