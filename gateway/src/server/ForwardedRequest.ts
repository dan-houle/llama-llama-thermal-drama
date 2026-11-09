// A request sent on to llama-server with the server's key. Its response
// streams back, and its record is built and logged once, when the exchange
// ends.
import {
  request,
  type ClientRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { forwardedHeaders } from "../gate/forwardedHeaders.ts";
import { withoutHopByHop } from "../gate/withoutHopByHop.ts";
import { errorMessage } from "../log/errorMessage.ts";
import { logExchange } from "../log/logExchange.ts";
import { sendError } from "./sendError.ts";
import type { Forwarding } from "./types/Forwarding.ts";
import type { LlamaUpstreamOptions } from "./types/LlamaUpstreamOptions.ts";

export class ForwardedRequest {
  private readonly forwarding: Forwarding;
  private readonly res: ServerResponse;
  private readonly options: LlamaUpstreamOptions;
  private readonly timings: { headers?: number; first_byte?: number } = {};
  private readonly responseChunks: Buffer[] = [];
  private outbound: ClientRequest | null = null;
  private response: IncomingMessage | null = null;
  private returned = 0;
  private finished = false;

  constructor(forwarding: Forwarding, options: LlamaUpstreamOptions) {
    this.forwarding = forwarding;
    this.res = forwarding.res;
    this.options = options;
  }

  // The body goes as one buffer, so it's sent with its exact length rather
  // than whatever framing the client used.
  send(): void {
    const { request: sent, body, signal } = this.forwarding;
    // A listener added to a signal already aborted never fires, so a request
    // whose body arrived as the gateway stopped is cut here instead.
    if (signal.aborted) {
      this.cut("the gateway stopped before the request was sent");
      return;
    }
    const headers = forwardedHeaders(sent.headers, this.options.serverKey);
    headers["content-length"] = String(body.length);
    const outbound = request({
      host: this.options.host,
      port: this.options.port,
      method: sent.method,
      path: sent.path,
      headers,
    });
    this.outbound = outbound;
    outbound.on("response", this.onResponse);
    outbound.on("error", this.onOutboundError);
    this.res.on("close", this.onClientClose);
    this.res.on("error", this.onClientError);
    signal.addEventListener("abort", this.onStop);
    outbound.end(body);
  }

  // The handlers that relay the response catch what they throw, since an
  // exception in an event handler would stop the gateway.
  private readonly onResponse = (response: IncomingMessage): void => {
    try {
      this.timings.headers = this.elapsed();
      this.response = response;
      this.res.writeHead(
        response.statusCode ?? 502,
        withoutHopByHop(response.headers),
      );
      response.on("data", this.onResponseData);
      response.on("end", this.onResponseEnd);
      response.on("error", this.onResponseError);
    } catch (err) {
      this.abandon(`gateway: ${errorMessage(err)}`, "gateway failed");
    }
  };

  private readonly onResponseData = (chunk: Buffer): void => {
    try {
      if (this.responseChunks.length === 0) {
        this.timings.first_byte = this.elapsed();
      }
      this.responseChunks.push(chunk);
      this.res.write(chunk);
      this.returned += chunk.length;
    } catch (err) {
      this.abandon(`gateway: ${errorMessage(err)}`, "gateway failed");
    }
  };

  private readonly onResponseEnd = (): void => {
    try {
      this.res.end();
      this.finish();
    } catch (err) {
      this.abandon(`gateway: ${errorMessage(err)}`, "gateway failed");
    }
  };

  private readonly onResponseError = (err: Error): void => {
    this.abandon(`upstream response: ${err.message}`, err.message);
  };

  private readonly onOutboundError = (err: Error): void => {
    this.abandon(`upstream request: ${err.message}`, err.message);
  };

  private readonly onClientClose = (): void => {
    this.cut("the client closed the connection before the response ended");
  };

  private readonly onClientError = (err: Error): void => {
    this.cut(`client connection: ${err.message}`);
  };

  private readonly onStop = (): void => {
    this.cut("the gateway stopped before the response ended");
  };

  // Ends the exchange when its client connection is gone or going: the record
  // gets the status answered so far, or 499, nginx's status for a client that
  // left before it was answered, and the upstream request is dropped so
  // llama-server stops generating.
  private cut(error: string): void {
    if (this.finished) return;
    this.finish(error, this.res.headersSent ? this.res.statusCode : 499);
    this.outbound?.destroy();
    this.res.destroy();
  }

  // Ends the exchange early: answers 502 if the client has had nothing yet,
  // or cuts its response off, and drops the upstream request. Cleaning up can
  // fire the other handlers, so only the first call does anything. If even
  // the 502 can't be written, the client's connection is dropped instead.
  private abandon(error: string, message: string): void {
    if (this.finished) return;
    const answered = this.res.headersSent;
    if (!answered) {
      try {
        this.returned = Buffer.byteLength(sendError(this.res, 502, message));
      } catch {
        this.res.destroy();
      }
    }
    this.finish(error, answered ? this.res.statusCode : 502);
    this.outbound?.destroy();
    if (answered) this.res.destroy();
  }

  // Builds the record and logs it, once, with its error and the status the
  // client was answered.
  private finish(error?: string, status = this.res.statusCode): void {
    if (this.finished) return;
    this.finished = true;
    this.forwarding.signal.removeEventListener("abort", this.onStop);
    const { arrival, request: sent, received, fold, body } = this.forwarding;
    logExchange(
      {
        seq: arrival.seq,
        started_at: arrival.startedAt.toISOString(),
        timings_ms: { ...this.timings, end: this.elapsed() },
        bytes: { received, forwarded: body.length, returned: this.returned },
        request: sent,
        folded: fold?.folded,
        forwarded_body: fold?.body,
        response:
          this.response === null
            ? undefined
            : {
                status: this.response.statusCode ?? 502,
                headers: this.response.headers,
                body: Buffer.concat(this.responseChunks).toString("utf8"),
              },
        error,
      },
      status,
    );
  }

  private elapsed(): number {
    return Math.round(performance.now() - this.forwarding.arrival.started);
  }
}
