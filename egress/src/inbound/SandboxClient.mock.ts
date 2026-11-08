// A test client that writes raw HTTP, so it can send what a normal client
// wouldn't. It buffers what it receives, so replies on one connection can be
// read in turn.
import type { Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import type { TLSSocket } from "node:tls";
import type { Reply } from "./types/Reply.mock.ts";

// What reply() returns when the connection closes or goes quiet first.
export const NO_REPLY: Reply = {
  status: null,
  headers: {},
  body: Buffer.alloc(0),
};

export class MockSandboxClient {
  buffer = Buffer.alloc(0);
  closed = false;
  readonly socket: Socket | TLSSocket;

  constructor(socket: Socket | TLSSocket) {
    this.socket = socket;
    socket.on("data", this.onData);
    socket.on("close", this.onClose);
    socket.on("error", this.onClose);
  }

  // A raw HTTP/1.1 request.
  static request(
    method: string,
    path: string,
    {
      host = "registry.npmjs.org",
      headers = [] as [string, string][],
      body = "",
    } = {},
  ): string {
    const lines = [`${method} ${path} HTTP/1.1`, `Host: ${host}`];
    for (const [name, value] of headers) lines.push(`${name}: ${value}`);
    if (body) lines.push(`Content-Length: ${Buffer.byteLength(body)}`);
    return lines.join("\r\n") + "\r\n\r\n" + body;
  }

  send(data: string | Buffer): void {
    this.socket.write(data);
  }

  async reply({ headOnly = false, timeoutMs = 5000 } = {}): Promise<Reply> {
    const deadline = Date.now() + timeoutMs;
    while (!this.buffer.includes("\r\n\r\n") && !this.closed) {
      if (Date.now() > deadline) return NO_REPLY;
      await sleep(10);
    }
    const end = this.buffer.indexOf("\r\n\r\n");
    if (end < 0) return NO_REPLY;
    const lines = this.buffer.subarray(0, end).toString("latin1").split("\r\n");
    const headers: Record<string, string> = {};
    for (const line of lines.slice(1)) {
      const colon = line.indexOf(":");
      headers[line.slice(0, colon).trim().toLowerCase()] = line
        .slice(colon + 1)
        .trim();
    }
    const length = headOnly ? 0 : Number(headers["content-length"] ?? 0);
    const total = end + 4 + length;
    while (
      this.buffer.length < total &&
      !this.closed &&
      Date.now() <= deadline
    ) {
      await sleep(10);
    }
    const body = this.buffer.subarray(end + 4, total);
    this.buffer = this.buffer.subarray(total);
    return { status: Number(lines[0]?.split(" ")[1]), headers, body };
  }

  // Stops reading, so the socket can be handed to TLS.
  stopReading(): void {
    this.socket.off("data", this.onData);
  }

  close(): void {
    this.socket.destroy();
  }

  private readonly onData = (chunk: Buffer): void => {
    this.buffer = Buffer.concat([this.buffer, chunk]);
  };

  private readonly onClose = (): void => {
    this.closed = true;
  };
}
