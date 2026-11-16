import type { IncomingMessage, ServerResponse } from 'node:http';
import { finished } from 'node:stream/promises';
import { sendText } from '../server/sendText.ts';

// Answering while the client is still sending, then closing, can reset the connection before the
// client reads the answer. Past this, the proxy answers anyway and the client may see the reset.
const MAX_BODY_BYTES = 16 * 1024 * 1024;

// Rejects if the client leaves before it has the answer.
export async function refuseRequest(
  req: IncomingMessage,
  res: ServerResponse,
  reason: string,
): Promise<void> {
  await readBodyUpToLimit(req);
  sendText(res, 403, reason);
  await finished(res);
}

async function readBodyUpToLimit(req: IncomingMessage): Promise<void> {
  const passedLimit = new Promise<void>((resolve) => {
    let bodyBytes = 0;
    req.on('data', (chunk: Buffer) => {
      bodyBytes += chunk.length;
      if (bodyBytes > MAX_BODY_BYTES) {
        resolve();
      }
    });
  });
  await Promise.race([finished(req), passedLimit]);
}
