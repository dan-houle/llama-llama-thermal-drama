export type ReadBodyResult = {
  readonly body: Buffer | null; // null when over the limit
  readonly receivedBytes: number;
};
