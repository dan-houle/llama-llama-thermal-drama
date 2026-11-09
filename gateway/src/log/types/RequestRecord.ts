import type { IncomingHttpHeaders } from "node:http";

// A request as the client sent it. Its headers are kept as sent: the log
// redacts them when it writes the record. The body is parsed JSON when it is
// JSON, so the log stays readable, the raw text otherwise, and null when
// empty. It's left out when the request was refused before its body was read.
export type RequestRecord = {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body?: unknown;
};
