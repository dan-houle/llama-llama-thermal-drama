// An allowed request: sent through Forwarder with both bodies streamed, and
// logged once, when the response ends or anything fails.
import type { ClientRequest, IncomingMessage, ServerResponse } from "node:http";
import { MAX_REQUEST_BODY } from "../limits.ts";
import { BodySample } from "../log/BodySample.ts";
import type { Arrival } from "../log/types/Arrival.ts";
import type { LogRecord } from "../log/types/LogRecord.ts";
import type { LogSink } from "../log/types/LogSink.ts";
import type { Forwarder } from "../outbound/Forwarder.ts";
import { responseHeaders } from "../outbound/forwardedHeaders.ts";
import { sendText } from "./sendText.ts";

export class ForwardedRequest {
  private readonly req: IncomingMessage;
  private readonly res: ServerResponse;
  private readonly arrival: Arrival;
  private readonly log: LogSink;
  private readonly body = new BodySample();
  private outbound: ClientRequest | null = null;
  private status: number | null = null;
  private responseBytes: number | null = null;
  private siteAddress: string | null = null;
  private logged = false;

  constructor(
    req: IncomingMessage,
    res: ServerResponse,
    arrival: Arrival,
    log: LogSink,
  ) {
    this.req = req;
    this.res = res;
    this.arrival = arrival;
    this.log = log;
  }

  send(forwarder: Forwarder, host: string): void {
    try {
      this.outbound = forwarder.send(host, this.req);
    } catch (error) {
      this.onOutboundError(error as Error);
      return;
    }
    this.outbound.on("response", this.onResponse);
    this.outbound.on("timeout", this.onOutboundTimeout);
    this.outbound.on("error", this.onOutboundError);
    this.res.on("close", this.onClientClose);
    this.req.on("data", this.onRequestBody);
    this.req.pipe(this.outbound);
  }

  private readonly onRequestBody = (chunk: Buffer): void => {
    this.body.add(chunk);
    if (this.body.size > MAX_REQUEST_BODY) {
      this.outbound?.destroy(new Error("request body too large"));
    }
  };

  private readonly onResponse = (response: IncomingMessage): void => {
    this.siteAddress = response.socket.remoteAddress ?? null;
    this.status = response.statusCode ?? 502;
    this.responseBytes = 0;
    this.res.writeHead(this.status, responseHeaders(response.headers));
    response.on("data", this.onResponseBody);
    response.on("end", this.onResponseEnd);
    response.on("error", this.onResponseError);
    response.pipe(this.res);
  };

  private readonly onResponseBody = (chunk: Buffer): void => {
    this.responseBytes = (this.responseBytes ?? 0) + chunk.length;
  };

  private readonly onResponseEnd = (): void => {
    this.writeRecord();
  };

  private readonly onResponseError = (error: Error): void => {
    this.res.destroy();
    this.writeRecord(error.message);
  };

  private readonly onOutboundTimeout = (): void => {
    this.outbound?.destroy(new Error("outbound idle timeout"));
  };

  // Before the response, the client gets a 502; after it, the response can
  // only be cut off.
  private readonly onOutboundError = (error: Error): void => {
    if (this.res.headersSent) {
      this.res.destroy();
    } else {
      this.status = 502;
      sendText(this.res, 502, error.message);
    }
    this.writeRecord(error.message);
  };

  private readonly onClientClose = (): void => {
    if (this.res.writableFinished) return;
    this.outbound?.destroy();
    this.writeRecord("the client closed the connection");
  };

  // Several of the events above can end one request, so only the first
  // writes its record.
  private writeRecord(error?: string): void {
    if (this.logged) return;
    this.logged = true;
    const record: LogRecord = {
      ...this.arrival,
      decision: "allow",
      reason: null,
      status: this.status,
      bytes: this.responseBytes,
      address: this.siteAddress,
      body: this.body.forLog(),
    };
    if (error !== undefined) record.error = error;
    this.log.write(record);
  }
}
