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
  sni: string | undefined;
  address: string; // the address the tunnel checked, where each request goes
  headers: NodeJS.Dict<string[]>; // as the client sent them; the logger redacts credentials
  body: BodySample | undefined;
};
