import type { IncomingHttpHeaders } from "node:http";

// The headers that describe one connection rather than the request (RFC 9110
// section 7.6.1), plus the old proxy-connection. Node sets its own for the
// connection it opens.
const hopByHop = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

// The headers without the hop-by-hop ones, and without any that Connection
// names as such. The input isn't modified.
export function withoutHopByHop(
  headers: IncomingHttpHeaders,
): IncomingHttpHeaders {
  const named = namesIn(headers.connection);
  const kept: IncomingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!hopByHop.has(name) && !named.has(name)) kept[name] = value;
  }
  return kept;
}

// The header names a Connection value lists, in lower case.
function namesIn(connection: string | undefined): Set<string> {
  const names = new Set<string>();
  for (const name of (connection ?? "").split(",")) {
    const trimmed = name.trim().toLowerCase();
    if (trimmed !== "") names.add(trimmed);
  }
  return names;
}
