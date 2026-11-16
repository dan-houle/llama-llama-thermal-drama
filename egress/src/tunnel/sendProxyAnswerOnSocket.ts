import { STATUS_CODES } from 'node:http';
import type { Duplex } from 'node:stream';

// Written to the socket itself, since Node gives a CONNECT no response object. Closes the
// connection once the answer has been sent, so a client that stays can't hold it open.
export function sendProxyAnswerOnSocket(socket: Duplex, status: number, message: string): void {
  // The newline ends curl's output cleanly in a terminal.
  const body = `ltd-egress: ${message}\n`;
  const head = [
    `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ''}`,
    'content-type: text/plain',
    `content-length: ${Buffer.byteLength(body)}`,
    'connection: close',
  ];
  socket.end(`${head.join('\r\n')}\r\n\r\n${body}`, () => {
    socket.destroy();
  });
}
