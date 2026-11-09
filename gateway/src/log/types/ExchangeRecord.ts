import type { IncomingHttpHeaders } from "node:http";
import type { RequestRecord } from "./RequestRecord.ts";

// Everything logged about one request: what it sent and what it got back.
// Built once, when the exchange ends.
export type ExchangeRecord = {
  readonly seq: number;
  readonly started_at: string;
  // Since the request arrived: when llama-server's headers came, when its
  // first body byte came, and when the exchange ended.
  readonly timings_ms: {
    readonly headers?: number;
    readonly first_byte?: number;
    readonly end: number;
  };
  // Body sizes: from the client, on to llama-server, and back to the client.
  readonly bytes: {
    readonly received: number;
    readonly forwarded: number;
    readonly returned: number;
  };
  readonly request: RequestRecord;
  // Set only when the gate or the body limit refused the request.
  readonly refused?: boolean;
  // Set only when the fold rule changed the request.
  readonly folded?: number[] | undefined;
  readonly forwarded_body?: unknown;
  // What llama-server sent, whole or as far as it got before the exchange
  // ended early.
  readonly response?:
    | {
        readonly status: number;
        readonly headers: IncomingHttpHeaders;
        readonly body: string;
      }
    | undefined;
  readonly error?: string | undefined;
};
