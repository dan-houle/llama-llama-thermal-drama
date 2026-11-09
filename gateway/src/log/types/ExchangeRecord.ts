import type { IncomingHttpHeaders } from "node:http";
import type { RequestRecord } from "./RequestRecord.ts";

export type ExchangeRecord = {
  readonly seq: number;
  readonly started_at: string;
  // Since the request arrived.
  readonly timings_ms: {
    readonly upstream_headers?: number;
    readonly upstream_first_byte?: number;
    readonly end: number;
  };
  readonly bytes: {
    readonly received: number;
    readonly forwarded: number;
    readonly returned: number;
  };
  readonly request: RequestRecord;
  readonly refused?: boolean;
  readonly rewritten_system_messages?: number[] | undefined; // indexes
  readonly forwarded_body?: unknown;
  readonly upstream_response?:
    | {
        readonly status: number;
        readonly headers: IncomingHttpHeaders;
        readonly body: string;
      }
    | undefined;
  readonly gateway_response?: {
    readonly status: number;
    readonly body: string;
  };
  readonly error?: string | undefined;
};
