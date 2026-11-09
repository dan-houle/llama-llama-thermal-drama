import type { IncomingHttpHeaders, ServerResponse } from "node:http";
import type { ExchangeRecord } from "../../log/types/ExchangeRecord.ts";

// A request the gate allowed, ready to send on.
export type Forwarding = {
  res: ServerResponse;
  record: ExchangeRecord; // its log record so far
  started: number; // performance.now() once its body had arrived
  headers: IncomingHttpHeaders; // as the client sent them
  body: Buffer; // after the fold rule
};
