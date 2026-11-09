// The gateway's HTTP server. It numbers each request, refuses it from its
// headers or reads its body, and hands what's left to its upstream.
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { getLogger } from "@logtape/logtape";
import { foldRequestBody } from "../fold/foldRequestBody.ts";
import { refusalFor } from "../gate/refusalFor.ts";
import type { Refusal } from "../gate/types/Refusal.ts";
import { errorMessage } from "../log/errorMessage.ts";
import { logExchange } from "../log/logExchange.ts";
import { requestRecord } from "../log/requestRecord.ts";
import type { RequestRecord } from "../log/types/RequestRecord.ts";
import { readBody } from "./readBody.ts";
import { sendError } from "./sendError.ts";
import type { Arrival } from "./types/Arrival.ts";
import type { BodyRead } from "./types/BodyRead.ts";
import type { GatewayServerOptions } from "./types/GatewayServerOptions.ts";

export class GatewayServer {
  private readonly options: GatewayServerOptions;
  private readonly server: Server;
  private readonly logger = getLogger(["gateway"]);
  // Aborted when the gateway stops, so open exchanges end with a record.
  private readonly stopping = new AbortController();
  // Answers in progress, so close() can wait for the requests still reading
  // their bodies to log that they were dropped.
  private readonly answering = new Set<Promise<void>>();
  private lastSeq = 0;

  constructor(options: GatewayServerOptions) {
    this.options = options;
    this.server = createServer(this.onRequest);
  }

  async listen(port: number, host: string): Promise<AddressInfo> {
    this.server.listen(port, host);
    await once(this.server, "listening");
    return this.server.address() as AddressInfo;
  }

  // Open exchanges end first, each logging that the gateway stopped, then
  // every connection closes, and requests still reading their bodies log
  // that they were dropped.
  async close(): Promise<void> {
    // Listening before anything closes: with no connections open, the close
    // event comes on the next tick, ahead of any await below.
    const closed = once(this.server, "close");
    this.stopping.abort();
    this.server.close();
    this.server.closeAllConnections();
    await Promise.all(this.answering);
    await closed;
  }

  private readonly onRequest = (
    req: IncomingMessage,
    res: ServerResponse,
  ): void => {
    const arrival: Arrival = {
      seq: ++this.lastSeq,
      startedAt: new Date(),
      started: performance.now(),
    };
    const answering = this.answer(req, res, arrival);
    this.answering.add(answering);
    void answering.finally(() => this.answering.delete(answering));
  };

  // The gate decides from the headers, so a refused request's body is never
  // kept, and the body limit refuses one that's too big once it has passed.
  private async answer(
    req: IncomingMessage,
    res: ServerResponse,
    arrival: Arrival,
  ): Promise<void> {
    const method = req.method ?? "GET";
    const path = req.url ?? "/";
    try {
      const refusal = refusalFor(
        method,
        path,
        req.headers,
        this.options.clientToken,
      );
      if (refusal) {
        this.refuse(
          res,
          arrival,
          requestRecord(method, path, req.headers),
          refusal,
          0,
        );
        return;
      }
      let read: BodyRead;
      try {
        read = await readBody(req, this.options.maxBodyBytes);
      } catch {
        this.logger.debug(
          "request {seq}: {method} {path} dropped: {reason} before its body ended",
          {
            seq: arrival.seq,
            method,
            path,
            reason: this.stopping.signal.aborted
              ? "the gateway stopped"
              : "the client left",
          },
        );
        return;
      }
      if (read.body === null) {
        const megabytes = this.options.maxBodyBytes / (1024 * 1024);
        this.refuse(
          res,
          arrival,
          requestRecord(method, path, req.headers),
          { status: 413, message: `request body over ${megabytes} MiB` },
          read.received,
        );
        return;
      }
      const request = requestRecord(method, path, req.headers, read.body);
      const fold = this.options.fold
        ? foldRequestBody(method, path, request.body)
        : null;
      this.options.upstream.forward({
        res,
        arrival,
        request,
        received: read.received,
        fold,
        body:
          fold === null ? read.body : Buffer.from(JSON.stringify(fold.body)),
        signal: this.stopping.signal,
      });
    } catch (err) {
      // One bad request mustn't take down the gateway, which every session
      // goes through.
      this.logger.error("request {seq}: gateway error: {error}", {
        seq: arrival.seq,
        error: errorMessage(err),
      });
      if (res.headersSent) res.destroy();
      else sendError(res, 500, "gateway failed");
    }
  }

  // Answers a refusal and logs its record. The body wasn't kept, so the record
  // has none: received is its size when the limit refused it, and 0 when the
  // gate did, since it refused before the body was read.
  private refuse(
    res: ServerResponse,
    arrival: Arrival,
    request: RequestRecord,
    refusal: Refusal,
    received: number,
  ): void {
    const answer = sendError(res, refusal.status, refusal.message);
    logExchange(
      {
        seq: arrival.seq,
        started_at: arrival.startedAt.toISOString(),
        timings_ms: { end: Math.round(performance.now() - arrival.started) },
        bytes: { received, forwarded: 0, returned: Buffer.byteLength(answer) },
        request,
        refused: true,
        response: { status: refusal.status, headers: {}, body: answer },
      },
      refusal.status,
    );
  }
}
