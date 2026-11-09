import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { getLogger } from "@logtape/logtape";
import { refusalFor } from "../gate/refusalFor.ts";
import type { Refusal } from "../gate/types/Refusal.ts";
import { errorMessage } from "../log/errorMessage.ts";
import { logExchange } from "../log/logExchange.ts";
import { requestRecord } from "../log/requestRecord.ts";
import type { RequestRecord } from "../log/types/RequestRecord.ts";
import { ForwardedRequest } from "./ForwardedRequest.ts";
import { rewriteSystemMessagesAsUserReminders } from "../systemMessages/rewriteSystemMessagesAsUserReminders.ts";
import { readBody } from "./readBody.ts";
import { sendError } from "./sendError.ts";
import type { Arrival } from "./types/Arrival.ts";
import type { BodyRead } from "./types/BodyRead.ts";
import type { GatewayServerOptions } from "./types/GatewayServerOptions.ts";

export class GatewayServer {
  private readonly options: GatewayServerOptions;
  private readonly server: Server;
  private readonly logger = getLogger(["gateway"]);
  // Lets open exchanges log their records before close() returns: closing
  // their connections would log them only after.
  private readonly stopping = new AbortController();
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

  async close(): Promise<void> {
    this.stopping.abort();
    this.server.close();
    this.server.closeAllConnections();
    await once(this.server, "close");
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
    void this.answer(req, res, arrival);
  };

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
        this.refuse(
          res,
          arrival,
          requestRecord(method, path, req.headers),
          { status: 413, message: "request body too large" },
          read.received,
        );
        return;
      }
      const request = requestRecord(method, path, req.headers, read.body);
      const rewrite = this.options.rewriteSystemMessages
        ? rewriteSystemMessagesAsUserReminders(request.body)
        : null;
      const forwarding = {
        res,
        arrival,
        request,
        received: read.received,
        rewrite,
        body:
          rewrite === null
            ? read.body
            : Buffer.from(JSON.stringify(rewrite.body)),
        signal: this.stopping.signal,
      };
      new ForwardedRequest(forwarding, this.options.upstream).send();
    } catch (err) {
      // JSON.stringify throws on nesting deeper than it can write, which
      // JSON.parse accepts.
      this.logger.error("request {seq}: gateway error: {error}", {
        seq: arrival.seq,
        error: errorMessage(err),
      });
      sendError(res, 500, "gateway failed");
    }
  }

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
