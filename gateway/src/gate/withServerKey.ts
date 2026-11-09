import type { IncomingHttpHeaders } from "node:http";

// The client's headers with its token replaced by llama-server's key.
export function withServerKey(
  headers: IncomingHttpHeaders,
  serverKey: string,
): IncomingHttpHeaders {
  const forwarded = { ...headers };
  delete forwarded["x-api-key"];
  forwarded.authorization = `Bearer ${serverKey}`;
  return forwarded;
}
