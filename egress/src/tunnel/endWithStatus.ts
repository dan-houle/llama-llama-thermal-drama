import { STATUS_CODES } from 'node:http';
import type { Duplex } from 'node:stream';

/**
 * The proxy's own answer to a CONNECT it won't relay, written straight to the socket since a CONNECT
 * has no response object, then closing the connection. Each line of the head ends with CRLF, and an
 * empty line ends the head.
 */
export function endWithStatus(socket: Duplex, status: number, message: string): void {
  // The newline ends the text cleanly in a terminal, such as curl's output.
  const body = `ltd-egress: ${message}\n`;
  const head = [
    `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ''}`,
    'content-type: text/plain',
    `content-length: ${Buffer.byteLength(body)}`,
    'connection: close',
  ];
  socket.end(`${head.join('\r\n')}\r\n\r\n${body}`);
}
