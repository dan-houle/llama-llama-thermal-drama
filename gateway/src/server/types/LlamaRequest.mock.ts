import type { IncomingHttpHeaders } from "node:http";

// A request as it reached the mock llama-server.
export type LlamaRequest = {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
};
