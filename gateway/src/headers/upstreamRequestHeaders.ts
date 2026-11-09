import type { IncomingHttpHeaders } from "node:http";
import { withoutHopByHopHeaders } from "./withoutHopByHopHeaders.ts";

export function upstreamRequestHeaders(
  clientHeaders: IncomingHttpHeaders,
  upstreamKey: string,
): IncomingHttpHeaders {
  const forwarded = withoutHopByHopHeaders(clientHeaders);
  // Node sets Host for the upstream connection.
  delete forwarded.host;
  delete forwarded["x-api-key"];
  forwarded.authorization = `Bearer ${upstreamKey}`;
  return forwarded;
}
