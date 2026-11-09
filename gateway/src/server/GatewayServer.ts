// The gateway's HTTP server. It numbers each request, reads its body whole,
// and refuses it or hands it to its upstream.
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
import { arrivalRecord } from "../log/arrivalRecord.ts";
import { requestSummary } from "../log/requestSummary.ts";
import type { ExchangeRecord } from "../log/types/ExchangeRecord.ts";
import { sendError } from "./sendError.ts";
import type { GatewayServerOptions } from "./types/GatewayServerOptions.ts";

export class GatewayServer {
  private readonly options: GatewayServerOptions;
  private readonly server: Server;
  private readonly logger = getLogger(["gateway"]);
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
    this.server.closeAllConnections();
    this.server.close();
    await once(this.server, "close");
  }

  private readonly onRequest = (
    req: IncomingMessage,
    res: ServerResponse,
  ): void => {
    void this.answer(req, res, ++this.lastSeq, new Date());
  };

  private async answer(
    req: IncomingMessage,
    res: ServerResponse,
    seq: number,
    startedAt: Date,
  ): Promise<void> {
    let body: Buffer;
    try {
      body = await this.readBody(req);
    } catch {
      return; // the client left before sending the whole body
    }
    try {
      const record = arrivalRecord(
        seq,
        startedAt,
        {
          method: req.method ?? "GET",
          path: req.url ?? "/",
          headers: req.headers,
        },
        body,
      );
      this.decide(req, res, record, body);
    } catch (err) {
      // One bad request mustn't take down the gateway, which every session
      // goes through.
      this.logger.error("request {seq}: gateway error: {error}", {
        seq,
        error: (err as Error).message,
      });
      if (res.headersSent) res.destroy();
      else sendError(res, 500, "gateway failed");
    }
  }

  private decide(
    req: IncomingMessage,
    res: ServerResponse,
    record: ExchangeRecord,
    body: Buffer,
  ): void {
    const started = performance.now();
    const { method, path } = record.request;
    const refusal = refusalFor(
      method,
      path,
      req.headers,
      this.options.clientToken,
    );
    if (refusal) {
      const answer = sendError(res, refusal.status, refusal.message);
      record.refused = true;
      record.response = { status: refusal.status, headers: {}, body: answer };
      record.bytes.returned = Buffer.byteLength(answer);
      record.timings_ms.end = Math.round(performance.now() - started);
      const summary = requestSummary(record, refusal.status);
      this.logger.warning(
        "request {seq}: {class} {method} {path} {status} refused",
        summary,
      );
      this.logger.debug(
        "request {seq}: received {bytes.received} bytes, forwarded {bytes.forwarded}, returned {bytes.returned}",
        { ...summary, ...record },
      );
      return;
    }
    this.options.upstream.forward({
      res,
      record,
      started,
      headers: req.headers,
      body: this.folded(record, body),
    });
  }

  // The body to forward: the original bytes unless the fold rule changed it.
  private folded(record: ExchangeRecord, body: Buffer): Buffer {
    if (!this.options.fold) return body;
    const { method, path } = record.request;
    const result = foldRequestBody(method, path, record.request.body);
    if (result === null) return body;
    record.folded = result.folded;
    record.forwarded_body = result.body;
    return Buffer.from(JSON.stringify(result.body));
  }

  private async readBody(req: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }
}
