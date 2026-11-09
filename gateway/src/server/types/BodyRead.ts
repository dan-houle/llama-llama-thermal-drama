// What readBody read: the body, or null when it was over the limit and
// dropped, and how many bytes the client sent either way.
export type BodyRead = {
  readonly body: Buffer | null;
  readonly received: number;
};
