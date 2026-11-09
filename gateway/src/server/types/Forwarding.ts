import type { ServerResponse } from "node:http";
import type { FoldedRequest } from "../../fold/types/FoldedRequest.ts";
import type { RequestRecord } from "../../log/types/RequestRecord.ts";
import type { Arrival } from "./Arrival.ts";

// A request the gate allowed, ready to send on. The exchange's record is
// built from it when the exchange ends.
export type Forwarding = {
  readonly res: ServerResponse;
  readonly arrival: Arrival;
  readonly request: RequestRecord; // as the client sent it
  readonly received: number; // the size of the body as the client sent it
  readonly fold: FoldedRequest | null; // what the fold rule changed, if anything
  readonly body: Buffer; // the bytes to send on, after the fold rule
  readonly signal: AbortSignal; // aborted when the gateway stops
};
