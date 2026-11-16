import type { BodySample } from '../../log/types/BodySample.ts';
import type { RequestEnding } from './RequestEnding.ts';

export type RequestOutcome = RequestEnding & {
  method: string;
  host: string; // the CONNECT host, where an allowed request is sent
  path: string; // the request line's target, with the query
  durationMs: number;
  sni: string | undefined;
  address: string; // the address the tunnel checked, where each request goes
  headers: NodeJS.Dict<string[]>; // as the client sent them; the logger redacts credentials
  body: BodySample | undefined;
};
