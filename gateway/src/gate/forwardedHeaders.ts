import type { IncomingHttpHeaders } from "node:http";
import { withoutHopByHop } from "./withoutHopByHop.ts";

// The headers a request goes to llama-server with: the client's, without the
// hop-by-hop ones, without its Host, which Node sets to llama-server's, and
// with its token replaced by llama-server's key.
export function forwardedHeaders(
  headers: IncomingHttpHeaders,
  serverKey: string,
): IncomingHttpHeaders {
  const forwarded = withoutHopByHop(headers);
  delete forwarded.host;
  delete forwarded["x-api-key"];
  forwarded.authorization = `Bearer ${serverKey}`;
  return forwarded;
}
