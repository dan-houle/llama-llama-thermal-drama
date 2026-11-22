import type { IncomingMessage } from 'node:http';

// How a request to llama-server went.
export type UpstreamResult =
  // llama-server's answer, its body still arriving.
  | { result: 'answered'; status: number; contentType: string | undefined; body: IncomingMessage }
  // llama-server refused the gateway's key or Host header, with this status.
  | { result: 'refused'; status: number }
  | { result: 'failed'; message: string; error: unknown }
  // The client left before llama-server answered.
  | { result: 'aborted' };
