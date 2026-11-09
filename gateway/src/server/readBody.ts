import type { IncomingMessage } from "node:http";
import type { BodyRead } from "./types/BodyRead.ts";

// Reads past maxBytes without keeping it, so the client gets 413, not a reset.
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
