import type { IncomingHttpHeaders } from 'node:http';
import type { RequestOptions } from 'node:https';
import { withoutHopByHop } from './withoutHopByHop.ts';

// A request from a tunnel always goes to the CONNECT host on port 443, with that host as its TLS
// name and Host header, whatever names the client sent.
export function buildSiteRequestOptions(request: {
  host: string;
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
}): RequestOptions {
  const { host, method, path, headers } = request;
  return {
    host,
    port: 443,
    servername: host,
    method,
    path,
    headers: { ...withoutHopByHop(headers), host },
  };
}
