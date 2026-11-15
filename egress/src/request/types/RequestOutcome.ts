export type RequestOutcome = {
  result: 'completed' | 'refused' | 'failed';
  host: string; // the CONNECT host, where an allowed request is sent
  address: string; // the host's address, which the tunnel checked and sends each request to
  sni: string | undefined; // the name in the client's TLS handshake, if it sent one
  hostHeaders: string[]; // every Host header the client sent
  method: string;
  path: string; // the request line's target, with the query
  status: number | undefined; // the client's answer, if it got one
  responseBytes: number; // the response body, as the site sent it
  durationMs: number;
  reason: string | undefined; // why the policy refused it
  error: string | undefined;
};
