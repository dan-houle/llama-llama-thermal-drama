import type { IncomingHttpHeaders } from "node:http";
import type { RequestRecord } from "./RequestRecord.ts";

export type ExchangeRecord = {
  readonly seq: number;
  readonly started_at: string;
  // Since the request arrived.
  readonly timings_ms: {
    readonly headers?: number;
    readonly first_byte?: number;
    readonly end: number;
  };
  readonly bytes: {
    readonly received: number;
    readonly forwarded: number;
    readonly returned: number;
  };
  readonly request: RequestRecord;
  readonly refused?: boolean;
  readonly folded?: number[] | undefined; // indexes of the folded messages
  readonly forwarded_body?: unknown;
  readonly response?:
    | {
        readonly status: number;
        readonly headers: IncomingHttpHeaders;
        readonly body: string;
      }
    | undefined;
  readonly error?: string | undefined;
};
