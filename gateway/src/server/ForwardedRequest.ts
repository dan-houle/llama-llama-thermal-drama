// A request sent on to llama-server with the server's key. Its response
// streams back, and its record is logged once, when the exchange ends.
import {
  request,
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { getLogger } from "@logtape/logtape";
import { withServerKey } from "../gate/withServerKey.ts";
import { requestSummary } from "../log/requestSummary.ts";
import type { ExchangeRecord } from "../log/types/ExchangeRecord.ts";
import { sendError } from "./sendError.ts";
import type { Forwarding } from "./types/Forwarding.ts";
import type { LlamaUpstreamOptions } from "./types/LlamaUpstreamOptions.ts";

export class ForwardedRequest {
  private readonly res: ServerResponse;
  private readonly record: ExchangeRecord;
  private readonly started: number;
  private readonly headers: IncomingHttpHeaders;
  private readonly body: Buffer;
  private readonly options: LlamaUpstreamOptions;
  private readonly logger = getLogger(["gateway"]);
  private readonly responseChunks: Buffer[] = [];
  private outbound: ClientRequest | null = null;
  private responseStatus = 0;
  private responseHeaders: IncomingHttpHeaders = {};
  private finished = false;

  constructor(forwarding: Forwarding, options: LlamaUpstreamOptions) {
    this.res = forwarding.res;
    this.record = forwarding.record;
    this.started = forwarding.started;
    this.headers = forwarding.headers;
    this.body = forwarding.body;
    this.options = options;
  }

  // The body goes as one buffer, so it's sent with its exact length rather
  // than whatever framing the client used.
  send(): void {
    const forwarded = withServerKey(this.headers, this.options.serverKey);
    delete forwarded["transfer-encoding"];
    forwarded["content-length"] = String(this.body.length);
    this.record.bytes.forwarded = this.body.length;
    const outbound = request({
      host: this.options.host,
      port: this.options.port,
      method: this.record.request.method,
      path: this.record.request.path,
      headers: forwarded,
    });
    this.outbound = outbound;
    outbound.on("response", this.onResponse);
    outbound.on("error", this.onOutboundError);
    this.res.on("close", this.onClientClose);
    outbound.end(this.body);
  }

  // The handlers that relay the response catch what they throw, since an
  // exception in an event handler would stop the gateway.
  private readonly onResponse = (response: IncomingMessage): void => {
    try {
      this.record.timings_ms.headers = this.elapsed();
      this.responseStatus = response.statusCode ?? 502;
      this.responseHeaders = response.headers;
      this.res.writeHead(this.responseStatus, this.responseHeaders);
      response.on("data", this.onResponseData);
      response.on("end", this.onResponseEnd);
      response.on("error", this.onResponseError);
    } catch (err) {
      this.abandon(`gateway: ${(err as Error).message}`, "gateway failed");
    }
  };

  private readonly onResponseData = (chunk: Buffer): void => {
    try {
      if (this.responseChunks.length === 0) {
        this.record.timings_ms.first_byte = this.elapsed();
      }
      this.responseChunks.push(chunk);
      this.res.write(chunk);
      this.record.bytes.returned += chunk.length;
    } catch (err) {
      this.abandon(`gateway: ${(err as Error).message}`, "gateway failed");
    }
  };

  private readonly onResponseEnd = (): void => {
    try {
      this.res.end();
      this.record.response = {
        status: this.responseStatus,
        headers: this.responseHeaders,
        body: Buffer.concat(this.responseChunks).toString("utf8"),
      };
      this.finish();
    } catch (err) {
      this.abandon(`gateway: ${(err as Error).message}`, "gateway failed");
    }
  };

  private readonly onResponseError = (err: Error): void => {
    this.abandon(`upstream response: ${err.message}`, err.message);
  };

  private readonly onOutboundError = (err: Error): void => {
    this.abandon(`upstream request: ${err.message}`, err.message);
  };

  // If the client leaves before its response ends, drop the upstream request
  // too, so llama-server stops generating. 499 is nginx's status for a client
  // that left before it was answered.
  private readonly onClientClose = (): void => {
    if (this.finished) return;
    this.finish(
      "client closed the connection before the response ended",
      this.res.headersSent ? this.res.statusCode : 499,
    );
    this.outbound?.destroy();
  };

  // Ends the exchange early: answers 502 if the client has had nothing yet,
  // or cuts its response off, and drops the upstream request. Cleaning up can
  // fire the other handlers, so only the first call does anything.
  private abandon(error: string, message: string): void {
    if (this.finished) return;
    const answered = this.res.headersSent;
    if (!answered) {
      const answer = sendError(this.res, 502, message);
      this.record.bytes.returned = Buffer.byteLength(answer);
    }
    this.finish(error, answered ? this.res.statusCode : 502);
    this.outbound?.destroy();
    if (answered) this.res.destroy();
  }

  // Logs the record once, with its error and the status the client was
  // answered.
  private finish(error?: string, status = this.res.statusCode): void {
    if (this.finished) return;
    this.finished = true;
    this.record.timings_ms.end = this.elapsed();
    if (error !== undefined) this.record.error = error;
    const summary = requestSummary(this.record, status);
    if (error === undefined) {
      this.logger.info(
        "request {seq}: {class} {method} {path} {status} in {timings_ms.end}ms",
        summary,
      );
    } else {
      this.logger.error(
        "request {seq}: {class} {method} {path} {status} {error}",
        summary,
      );
    }
    this.logger.debug(
      "request {seq}: received {bytes.received} bytes, forwarded {bytes.forwarded}, returned {bytes.returned}",
      { ...summary, ...this.record },
    );
  }

  private elapsed(): number {
    return Math.round(performance.now() - this.started);
  }
}
