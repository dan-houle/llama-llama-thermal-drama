// When a request arrived, and its number.
export type Arrival = {
  readonly seq: number;
  readonly startedAt: Date;
  readonly started: number; // performance.now() at that moment, for timings
};
