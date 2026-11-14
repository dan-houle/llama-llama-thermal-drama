import type { ServerResponse } from 'node:http';

// The proxy's own answer to a request, closing the connection after it.
export function sendText(res: ServerResponse, status: number, message: string): void {
  // The newline ends curl's output cleanly in a terminal.
  const body = `ltd-egress: ${message}\n`;
  res.writeHead(status, {
    'content-type': 'text/plain',
    'content-length': Buffer.byteLength(body),
    connection: 'close',
  });
  res.end(body);
}
