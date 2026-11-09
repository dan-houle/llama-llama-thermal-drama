export type FoldedRequest = {
  body: Record<string, unknown>; // the request body, with messages folded
  folded: number[]; // the indexes of the entries it folded
};
