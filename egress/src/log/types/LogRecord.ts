import type { Arrival } from "./Arrival.ts";
import type { Outcome } from "./Outcome.ts";

// One line of requests.jsonl.
export type LogRecord = Arrival & Outcome;
