import type { ExchangeRecord } from "./ExchangeRecord.ts";

// A request's record without its headers and bodies, with its class and the
// status the client was answered.
export type RequestSummary = {
  readonly seq: number;
  readonly class: string;
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly started_at: string;
  readonly timings_ms: ExchangeRecord["timings_ms"];
  readonly bytes: ExchangeRecord["bytes"];
  readonly refused: boolean | undefined;
  readonly folded: number[] | undefined;
  readonly error: string | undefined;
};
