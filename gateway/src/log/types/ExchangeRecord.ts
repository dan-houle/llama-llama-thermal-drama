import type { IncomingHttpHeaders } from "node:http";

// Everything logged about one request: what it sent and what it got back.
export type ExchangeRecord = {
  seq: number;
  started_at: string;
  timings_ms: { headers?: number; first_byte?: number; end?: number };
  // Body sizes: from the client, on to llama-server, and back to the client.
  bytes: { received: number; forwarded: number; returned: number };
  request: {
    method: string;
    path: string;
    headers: IncomingHttpHeaders;
    body: unknown;
  };
  // Present only when the gate refused the request.
  refused?: boolean;
  // Present only when the fold rule changed the request.
  folded?: number[];
  forwarded_body?: unknown;
  response?: {
    status: number;
    headers: IncomingHttpHeaders;
    body: string;
  };
  error?: string;
};
