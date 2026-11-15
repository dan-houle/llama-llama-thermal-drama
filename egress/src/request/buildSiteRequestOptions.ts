import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import type { RequestOptions } from 'node:https';
import { withoutCredentials } from './withoutCredentials.ts';
import { withoutHopByHop } from './withoutHopByHop.ts';

// A request from a tunnel always goes to the address the tunnel checked, on port 443, with the
// CONNECT host as its TLS name and Host header, whatever names the client sent. The site's
// certificate is checked against that name. Credentials never go out.
export function buildSiteRequestOptions(request: {
  host: string;
  address: string;
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
}): RequestOptions {
  const { host, address, method, path, headers } = request;
  const siteHeaders: OutgoingHttpHeaders = {
    ...withoutCredentials(withoutHopByHop(headers)),
    host,
  };
  // Node accepts a length with leading zeros, such as 010, so it goes out as the number Node read.
  // Node has already refused one that isn't plain digits. BigInt keeps any length exact.
  if (headers['content-length'] !== undefined) {
    siteHeaders['content-length'] = String(BigInt(headers['content-length']));
  }
  return {
    host: address,
    port: 443,
    servername: host,
    method,
    path,
    headers: siteHeaders,
  };
}
