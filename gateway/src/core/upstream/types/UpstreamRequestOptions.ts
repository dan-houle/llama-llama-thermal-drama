export type UpstreamRequestOptions = {
  host: string;
  port: number;
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
};
