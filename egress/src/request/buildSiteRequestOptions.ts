import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import type { RequestOptions } from 'node:https';
import { withoutCredentialHeaders } from './withoutCredentialHeaders.ts';
import { withoutHopByHopHeaders } from './withoutHopByHopHeaders.ts';

// The CONNECT host is the TLS name and Host header, whatever names the client sent, so the site's
// certificate is checked against it.
export function buildSiteRequestOptions({
  connectHost,
  siteIpAddress,
  method,
  requestTarget,
  headers,
}: {
  connectHost: string;
  siteIpAddress: string;
  method: string;
  requestTarget: string;
  headers: IncomingHttpHeaders;
}): RequestOptions {
  // The length is held back from the copy, and Transfer-Encoding is dropped from it as hop-by-hop,
  // so the request carries just the one framing set below. Two would give the site a choice.
  const { 'content-length': contentLength, ...otherHeaders } = headers;

  const siteHeaders: OutgoingHttpHeaders = {
    ...withoutCredentialHeaders(withoutHopByHopHeaders(otherHeaders)),
    host: connectHost,
  };

  if (headers['transfer-encoding'] !== undefined) {
    // Node chunks a body on its own only for some methods, such as POST, and a body without
    // framing would reach the site as another request. serveRequest has refused any coding but
    // chunked, so this names the body's framing exactly, in the spelling every parser reads alike.
    siteHeaders['transfer-encoding'] = 'chunked';
  } else if (contentLength !== undefined) {
    // Node accepts a length with leading zeros, such as 010, so it goes out as the number Node
    // read. Node has already refused one that isn't plain digits. BigInt keeps any length exact.
    siteHeaders['content-length'] = String(BigInt(contentLength));
  }

  return {
    host: siteIpAddress,
    port: 443,
    servername: connectHost,
    // Set, so NODE_TLS_REJECT_UNAUTHORIZED in the proxy's environment can't turn the check off.
    rejectUnauthorized: true,
    method,
    path: requestTarget,
    headers: siteHeaders,
  };
}
