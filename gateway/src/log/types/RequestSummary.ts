import type { ExchangeRecord } from "./ExchangeRecord.ts";

// A request's record without its headers and bodies, with its class and the
// status the client was answered.
export type RequestSummary = {
  seq: number;
  class: string;
  method: string;
  path: string;
  status: number;
  started_at: string;
  timings_ms: ExchangeRecord["timings_ms"];
  bytes: ExchangeRecord["bytes"];
  refused: boolean | undefined;
  folded: number[] | undefined;
  error: string | undefined;
};
