import type { IncomingMessage } from "node:http";
import type { ReadBodyResult } from "./types/ReadBodyResult.ts";

// Reads past maxBytes without keeping it, so the client gets 413, not a reset.
export async function readBody(
  req: IncomingMessage,
  maxBytes: number,
): Promise<ReadBodyResult> {
  const chunks: Buffer[] = [];
  let receivedBytes = 0;
  for await (const chunk of req) {
    receivedBytes += (chunk as Buffer).length;
    if (receivedBytes <= maxBytes) chunks.push(chunk as Buffer);
    else chunks.length = 0;
  }
  if (receivedBytes > maxBytes) return { body: null, receivedBytes };
  return { body: Buffer.concat(chunks), receivedBytes };
}
