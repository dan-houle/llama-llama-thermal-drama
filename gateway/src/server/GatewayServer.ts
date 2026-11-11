import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { getLogger } from "@logtape/logtape";
import { accessRefusalFor } from "../access/accessRefusalFor.ts";
import type { Refusal } from "../access/types/Refusal.ts";
import { errorMessage } from "../log/errorMessage.ts";
import { logExchange } from "../log/logExchange.ts";
import { requestRecord } from "../log/requestRecord.ts";
import type { RequestRecord } from "../log/types/RequestRecord.ts";
import { rewriteSystemMessagesAsUserReminders } from "../systemMessages/rewriteSystemMessagesAsUserReminders.ts";
import { ForwardedExchange } from "./ForwardedExchange.ts";
import { readBody } from "./readBody.ts";
import { sendGatewayError } from "./sendGatewayError.ts";
import type { AllowedRequest } from "./types/AllowedRequest.ts";
import type { RequestStart } from "./types/RequestStart.ts";
import type { GatewayServerOptions } from "./types/GatewayServerOptions.ts";
import type { ReadBodyResult } from "./types/ReadBodyResult.ts";

export class GatewayServer {
  private readonly options: GatewayServerOptions;
  private readonly server: Server;
  private readonly logger = getLogger(["gateway"]);
  // Lets open exchanges log their records before close() returns: closing
  // their connections would log them only after.
  private readonly shutdown = new AbortController();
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
    this.shutdown.abort();
    this.server.close();
    this.server.closeAllConnections();
    await once(this.server, "close");
  }

  private readonly onRequest = (
    req: IncomingMessage,
    res: ServerResponse,
  ): void => {
    const requestStart: RequestStart = {
      seq: ++this.lastSeq,
      startedAt: new Date(),
      monotonicStartMs: performance.now(),
    };
    void this.handleRequest(req, res, requestStart);
  };

  private async handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    requestStart: RequestStart,
  ): Promise<void> {
    const method = req.method ?? "GET";
    const path = req.url ?? "/";
    try {
      const refusal = accessRefusalFor(
        method,
        path,
        req.headers,
        this.options.clientToken,
      );
      if (refusal) {
        this.sendRefusal(
          res,
          requestStart,
          requestRecord(method, path, req.headers),
          refusal,
          0,
        );
        return;
      }
      let read: ReadBodyResult;
      try {
        read = await readBody(req, this.options.maxBodyBytes);
      } catch {
        this.logger.debug(
          "request {seq}: {method} {path} dropped: {reason} before its body ended",
          {
            seq: requestStart.seq,
            method,
            path,
            reason: this.shutdown.signal.aborted
              ? "the gateway stopped"
              : "the client left",
          },
        );
        return;
      }
      if (read.body === null) {
        this.sendRefusal(
          res,
          requestStart,
          requestRecord(method, path, req.headers),
          { status: 413, message: "request body too large" },
          read.receivedBytes,
        );
        return;
      }
      const clientRequest = requestRecord(method, path, req.headers, read.body);
      const rewrite = this.options.rewriteSystemMessages
        ? rewriteSystemMessagesAsUserReminders(clientRequest.body)
        : null;
      const allowedRequest: AllowedRequest = {
        requestStart,
        clientRequest,
        clientResponse: res,
        receivedBytes: read.receivedBytes,
        rewrite,
        upstreamBody:
          rewrite === null
            ? read.body
            : Buffer.from(JSON.stringify(rewrite.body)),
        shutdownSignal: this.shutdown.signal,
      };
      new ForwardedExchange(allowedRequest, this.options.upstream).start();
    } catch (err) {
      // JSON.stringify throws on nesting deeper than it can write, which
      // JSON.parse accepts.
      this.logger.error("request {seq}: gateway error: {error}", {
        seq: requestStart.seq,
        error: errorMessage(err),
      });
      sendGatewayError(res, 500, "gateway failed");
    }
  }

  private sendRefusal(
    res: ServerResponse,
    requestStart: RequestStart,
    clientRequest: RequestRecord,
    refusal: Refusal,
    receivedBytes: number,
  ): void {
    const answer = sendGatewayError(res, refusal.status, refusal.message);
    logExchange(
      {
        seq: requestStart.seq,
        started_at: requestStart.startedAt.toISOString(),
        timings_ms: {
          end: Math.round(performance.now() - requestStart.monotonicStartMs),
        },
        bytes: {
          received: receivedBytes,
          forwarded: 0,
          returned: Buffer.byteLength(answer),
        },
        request: clientRequest,
        refused: true,
        gateway_response: { status: refusal.status, body: answer },
      },
      refusal.status,
    );
  }
}
