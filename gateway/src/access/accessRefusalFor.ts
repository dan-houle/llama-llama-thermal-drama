import type { IncomingHttpHeaders } from "node:http";
import type { Refusal } from "./types/Refusal.ts";

// Exact matches, so nothing like /v1/messages/../slots gets through.
const allowedPaths = new Set([
  "/v1/messages",
  "/v1/messages?beta=true",
  "/v1/messages/count_tokens",
  "/v1/messages/count_tokens?beta=true",
]);

// Stops DNS rebinding: a rebinding page sends its own domain as Host.
// ltd-gateway is the exception (docs/backlog.md).
const allowedHostnames = new Set(["ltd-gateway", "127.0.0.1", "localhost"]);

// Host first, so websites learn nothing; then the path, so /slots gets the
// same 404 with or without the token.
export function accessRefusalFor(
  method: string,
  url: string,
  headers: IncomingHttpHeaders,
  clientToken: string,
): Refusal | null {
  if (!allowedHostnames.has(hostnameOf(headers.host))) {
    return { status: 403, message: "unknown host" };
  }
  if (method !== "POST" || !allowedPaths.has(url)) {
    return { status: 404, message: "not found" };
  }
  const hasToken =
    headers.authorization === `Bearer ${clientToken}` ||
    headers["x-api-key"] === clientToken;
  if (!hasToken) {
    return { status: 401, message: "invalid token" };
  }
  return null;
}

// Any port, since the published port can be changed.
function hostnameOf(host: string | undefined): string {
  return (host ?? "").toLowerCase().replace(/:\d+$/, "");
}
