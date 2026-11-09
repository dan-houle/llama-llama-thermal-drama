import type { IncomingHttpHeaders } from "node:http";

// Headers as sent: only the file sink redacts them.
export type RequestRecord = {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body?: unknown; // left out when refused before it was read
};
