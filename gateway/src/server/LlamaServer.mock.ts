// A stand-in for llama-server on a free local port. It records each request
// and, by mode, answers 200 with a small JSON body, holds the response open
// after one chunk, aborts it after one chunk, or never answers.
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import type { LlamaRequest } from "./types/LlamaRequest.mock.ts";

export class MockLlamaServer {
  readonly requests: LlamaRequest[] = [];
  mode: "answer" | "hold" | "abort" | "silent" = "answer";
  closedEarly = 0; // responses whose client left before they ended
  private readonly server: Server;

  constructor() {
    this.server = createServer(this.onRequest);
  }

  async start(): Promise<number> {
    this.server.listen(0, "127.0.0.1");
    await once(this.server, "listening");
    return (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    this.server.close();
    await once(this.server, "close");
  }

  last(): LlamaRequest {
    const request = this.requests.at(-1);
    if (request === undefined) throw new Error("no request reached llama");
    return request;
  }

  private readonly onRequest = (
    req: IncomingMessage,
    res: ServerResponse,
  ): void => {
    void this.answer(req, res);
  };

  private readonly onResponseClose = (): void => {
    this.closedEarly++;
  };

  private async answer(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    this.requests.push({
      method: req.method ?? "",
      path: req.url ?? "",
      headers: req.headers,
      body: Buffer.concat(chunks).toString("utf8"),
    });
    if (this.mode === "silent") {
      res.on("close", this.onResponseClose);
      return;
    }
    // proxy-connection is hop-by-hop: the gateway mustn't pass it on.
    res.writeHead(200, {
      "content-type": "application/json",
      "proxy-connection": "keep-alive",
    });
    if (this.mode === "answer") {
      res.end('{"ok":true}');
      return;
    }
    res.write("{");
    if (this.mode === "hold") {
      res.on("close", this.onResponseClose);
      return;
    }
    // Long enough for the headers and the chunk to reach the gateway first.
    await sleep(50);
    res.destroy();
  }
}
