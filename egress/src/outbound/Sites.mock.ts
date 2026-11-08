// Mock sites: one HTTPS server for every allowlisted name. It records each
// handshake's SNI and each request, and answers with the Host and path, or a
// large body for paths starting /big.
import { once } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import type { TLSSocket } from "node:tls";
import type { Certificates } from "../certs/types/Certificates.ts";
import type { SiteRequest } from "./types/SiteRequest.mock.ts";
import type { SitesMark } from "./types/SitesMark.mock.ts";

export class MockSites {
  static readonly BIG_RESPONSE = 3 * 1024 * 1024;

  handshakes: (string | false | null)[] = [];
  requests: SiteRequest[] = [];
  private readonly server: Server;

  constructor(certificates: Certificates) {
    this.server = createServer(
      { key: certificates.leafKey, cert: certificates.leafCert },
      this.onRequest,
    );
    this.server.on("secureConnection", this.onSecureConnection);
  }

  async start(): Promise<number> {
    this.server.listen(0, "127.0.0.1");
    await once(this.server, "listening");
    return (this.server.address() as AddressInfo).port;
  }

  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
  }

  requestsTo(path: string): SiteRequest[] {
    const matching: SiteRequest[] = [];
    for (const request of this.requests)
      if (request.path === path) matching.push(request);
    return matching;
  }

  mark(): SitesMark {
    return {
      handshakes: this.handshakes.length,
      requests: this.requests.length,
    };
  }

  // What has reached the mock since mark, after a moment for anything the
  // proxy was about to send.
  async seenSince(mark: SitesMark): Promise<SitesMark> {
    await sleep(100);
    return {
      handshakes: this.handshakes.length - mark.handshakes,
      requests: this.requests.length - mark.requests,
    };
  }

  private readonly onSecureConnection = (socket: TLSSocket): void => {
    this.handshakes.push(socket.servername);
  };

  private readonly onRequest = (
    req: IncomingMessage,
    res: ServerResponse,
  ): void => {
    void this.answer(req, res);
  };

  private async answer(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const chunks: Buffer[] = [];
    try {
      for await (const chunk of req) chunks.push(chunk as Buffer);
    } catch {
      return; // the proxy cut the request off, as for an oversized body
    }
    const path = req.url ?? "";
    const headers: string[] = [];
    for (const [index, item] of req.rawHeaders.entries()) {
      headers.push(index % 2 === 0 ? item.toLowerCase() : item);
    }
    this.requests.push({
      method: req.method ?? "",
      path,
      headers,
      body: Buffer.concat(chunks),
    });
    const payload = path.startsWith("/big")
      ? Buffer.alloc(MockSites.BIG_RESPONSE, "x")
      : Buffer.from(`site ${req.headers.host} ${path}`);
    res.writeHead(200, {
      "content-type": "text/plain",
      "content-length": payload.length,
    });
    res.end(req.method === "HEAD" ? undefined : payload);
  }
}
