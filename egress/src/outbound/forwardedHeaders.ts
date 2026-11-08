// Which headers cross the proxy. Hop-by-hop headers never do, in either
// direction, and credentials never go out.
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from "node:http";

// Dropped from every request, so a token the agent finds or is fed can't
// authenticate anything.
const STRIPPED_HEADERS = ["authorization", "proxy-authorization", "cookie"];

// Per-connection headers, never forwarded. The proxy answers Expect itself.
const HOP_BY_HOP = [
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "expect",
];

// A request's headers as forwarded: no credentials, and the tunnel's
// host as Host.
export function requestHeaders(
  headers: IncomingHttpHeaders,
  host: string,
): OutgoingHttpHeaders {
  const forwarded = withoutHopByHop(headers, STRIPPED_HEADERS);
  forwarded.host = host;
  return forwarded;
}

export function responseHeaders(
  headers: IncomingHttpHeaders,
): OutgoingHttpHeaders {
  return withoutHopByHop(headers, []);
}

// Also drops any header the Connection header names, as hop-by-hop.
function withoutHopByHop(
  headers: IncomingHttpHeaders,
  alsoDropped: readonly string[],
): OutgoingHttpHeaders {
  const dropped = new Set([...HOP_BY_HOP, ...alsoDropped]);
  for (const token of (headers.connection ?? "").split(",")) {
    dropped.add(token.trim().toLowerCase());
  }
  const kept: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined && !dropped.has(name)) kept[name] = value;
  }
  return kept;
}
