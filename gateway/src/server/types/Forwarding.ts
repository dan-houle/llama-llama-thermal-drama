import type { ServerResponse } from "node:http";
import type { RequestRecord } from "../../log/types/RequestRecord.ts";
import type { SystemMessageRewrite } from "../../systemMessages/types/SystemMessageRewrite.ts";
import type { Arrival } from "./Arrival.ts";

export type Forwarding = {
  readonly res: ServerResponse;
  readonly arrival: Arrival;
  readonly request: RequestRecord; // as received
  readonly received: number; // body size from the client
  readonly rewrite: SystemMessageRewrite | null;
  readonly body: Buffer; // what's sent on, after the rewrite
  readonly signal: AbortSignal; // aborted when the gateway stops
};
