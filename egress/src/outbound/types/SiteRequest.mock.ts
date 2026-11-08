// A request as it reached the mock sites.
export type SiteRequest = {
  method: string;
  path: string;
  headers: string[];
  body: Buffer;
};
