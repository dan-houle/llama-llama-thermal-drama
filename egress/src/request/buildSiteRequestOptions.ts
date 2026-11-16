import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import type { RequestOptions } from 'node:https';
import { withoutCredentials } from './withoutCredentials.ts';
import { withoutHopByHop } from './withoutHopByHop.ts';

// The CONNECT host is the TLS name and Host header, whatever names the client sent, so the site's
// certificate is checked against it.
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
  // Node chunks a body on its own only for some methods, such as POST, and a body without framing
  // would reach the site as another request.
  if (headers['transfer-encoding'] !== undefined) {
    siteHeaders['transfer-encoding'] = 'chunked';
  }
  return {
    host: address,
    port: 443,
    servername: host,
    // Set, so NODE_TLS_REJECT_UNAUTHORIZED in the proxy's environment can't turn the check off.
    rejectUnauthorized: true,
    method,
    path,
    headers: siteHeaders,
  };
}
