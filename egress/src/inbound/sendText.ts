import type { ServerResponse } from "node:http";

// The proxy's own answer to a request, closing the connection after it.
export function sendText(
  res: ServerResponse,
  status: number,
  text: string,
): void {
  const body = `ltd-egress: ${text}\n`;
  res.writeHead(status, {
    "content-type": "text/plain",
    "content-length": Buffer.byteLength(body),
    connection: "close",
  });
  res.end(body);
}
