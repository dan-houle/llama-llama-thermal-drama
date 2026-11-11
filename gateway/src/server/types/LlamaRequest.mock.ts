import type { IncomingHttpHeaders } from "node:http";

// A request as it reached the mock llama-server.
export type LlamaRequest = {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
};
