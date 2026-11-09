import type { IncomingHttpHeaders } from "node:http";
import { withoutHopByHop } from "./withoutHopByHop.ts";

export function forwardedHeaders(
  headers: IncomingHttpHeaders,
  serverKey: string,
): IncomingHttpHeaders {
  const forwarded = withoutHopByHop(headers);
  // Node sets Host for the upstream connection.
  delete forwarded.host;
  delete forwarded["x-api-key"];
  forwarded.authorization = `Bearer ${serverKey}`;
  return forwarded;
}
