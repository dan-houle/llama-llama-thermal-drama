export type UpstreamRequest = {
  host: string;
  port: number;
  key: string;
  method: string;
  path: string;
  body: unknown;
};
