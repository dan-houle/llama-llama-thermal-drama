export type Arrival = {
  readonly seq: number;
  readonly startedAt: Date;
  readonly started: number; // performance.now(), for durations
};
