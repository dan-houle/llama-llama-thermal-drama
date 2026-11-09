export type RequestStart = {
  readonly seq: number;
  readonly startedAt: Date;
  readonly monotonicStartMs: number;
};
