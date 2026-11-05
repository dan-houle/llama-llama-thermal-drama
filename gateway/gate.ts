// What the gateway lets through to llama-server. The agent holds a fixed
// placeholder rather than the server's key, so this is what keeps a client to
// the Messages API, and the gateway adds the real key only after it passes.
import type { IncomingHttpHeaders } from "node:http";

// The only requests Claude Code sends. Compared as whole strings, so nothing
// like /v1/messages/../slots can get through.
const allowedPaths = new Set([
  "/v1/messages",
  "/v1/messages?beta=true",
  "/v1/messages/count_tokens",
  "/v1/messages/count_tokens?beta=true",
]);

// The names the gateway is reached by: from the agent, and on the Mac. A page
// using DNS rebinding reaches the published port under its own domain, and
// the browser sends that domain here, so this keeps websites out now that the
// placeholder, which anyone can read, is all a request needs.
const allowedHostnames = new Set(["ltd-gateway", "127.0.0.1", "localhost"]);

export type Refusal = { status: number; message: string };

// Why a request can't go upstream, or null if it can. Host comes first, so a
// website learns nothing, then the path, so a client without the token gets
// the same 404 for /slots as one with it.
export function refusalFor(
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

// The Host header without its port, in lower case. The port isn't checked: a
// published port can be changed, and a rebinding page's domain is refused on
// any port.
function hostnameOf(host: string | undefined): string {
  return (host ?? "").toLowerCase().replace(/:\d+$/, "");
}
