// A request for llama-server, before it's encoded: the key becomes a header
// and the body JSON.
export type UpstreamRequest = {
  host: string;
  port: number;
  key: string;
  path: string;
  body: unknown;
};
