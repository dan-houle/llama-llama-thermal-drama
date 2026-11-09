import type { IncomingMessage } from "node:http";
import type { BodyRead } from "./types/BodyRead.ts";

// A request's body, whole. Past maxBytes the body is dropped but still read
// to its end, so the client gets an answer rather than a reset connection.
// Rejects if the client leaves first.
export async function readBody(
  req: IncomingMessage,
  maxBytes: number,
): Promise<BodyRead> {
  const chunks: Buffer[] = [];
  let received = 0;
  for await (const chunk of req) {
    received += (chunk as Buffer).length;
    if (received <= maxBytes) chunks.push(chunk as Buffer);
    else chunks.length = 0;
  }
  if (received > maxBytes) return { body: null, received };
  return { body: Buffer.concat(chunks), received };
}
