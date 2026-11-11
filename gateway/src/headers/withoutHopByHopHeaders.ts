import type { IncomingHttpHeaders } from "node:http";

// RFC 9110 section 7.6.1, plus the legacy proxy-connection.
const hopByHopHeaderNames = new Set([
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

export function withoutHopByHopHeaders(
  headers: IncomingHttpHeaders,
): IncomingHttpHeaders {
  const listedInConnection = headerNamesListedIn(headers.connection);
  const kept: IncomingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!hopByHopHeaderNames.has(name) && !listedInConnection.has(name)) {
      kept[name] = value;
    }
  }
  return kept;
}

function headerNamesListedIn(connection: string | undefined): Set<string> {
  const names = new Set<string>();
  for (const name of (connection ?? "").split(",")) {
    const trimmed = name.trim().toLowerCase();
    if (trimmed !== "") names.add(trimmed);
  }
  return names;
}
