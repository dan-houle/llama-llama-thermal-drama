export type RequestOutcome = {
  result: 'completed' | 'failed';
  host: string; // the CONNECT host, where the request was sent
  method: string;
  path: string; // with the query
  status: number | undefined; // the client's answer, if it got one
  responseBytes: number; // the response body, as the site sent it
  durationMs: number;
  error: string | undefined;
};
