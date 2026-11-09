import type { ServerResponse } from "node:http";

// The gateway's own JSON error answer, to a response not yet started. Returns
// the body, for the record.
export function sendError(
  res: ServerResponse,
  status: number,
  message: string,
): string {
  const body = JSON.stringify({ error: { type: "gateway_error", message } });
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body);
  return body;
}
