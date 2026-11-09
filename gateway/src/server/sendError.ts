import type { ServerResponse } from "node:http";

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
