export type UpstreamRequestOptions = {
  host: string;
  port: number;
  path: string;
  headers: Record<string, string>;
  body: string;
};
