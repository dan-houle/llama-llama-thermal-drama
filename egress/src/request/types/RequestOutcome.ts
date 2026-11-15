import type { BodySample } from '../../log/types/BodySample.ts';

export type RequestOutcome = {
  result: 'completed' | 'refused' | 'failed';
  method: string;
  host: string; // the CONNECT host, where an allowed request is sent
  path: string; // the request line's target, with the query
  status: number | undefined; // the client's answer, if it got one
  reason: string | undefined; // why the policy refused it
  error: string | undefined;
  durationMs: number;
  responseBytes: number; // the response body, as the site sent it
  sni: string | undefined; // the name in the client's TLS handshake, if it sent one
  address: string; // the host's address, which the tunnel checked and sends each request to
  headers: NodeJS.Dict<string[]>; // every header the client sent, which the logger redacts
  body: BodySample | undefined; // a sample of the request body, if it had one
};
