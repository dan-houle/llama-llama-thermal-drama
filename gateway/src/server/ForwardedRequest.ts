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
import type { Upstream } from "./types/Upstream.ts";

export class ForwardedRequest {
  private readonly forwarding: Forwarding;
  private readonly res: ServerResponse;
  private readonly upstream: Upstream;
  private readonly timings: { headers?: number; first_byte?: number } = {};
  private readonly responseChunks: Buffer[] = [];
  private outbound: ClientRequest | null = null;
  private response: IncomingMessage | null = null;
  private returned = 0;
  private finished = false;

  constructor(forwarding: Forwarding, upstream: Upstream) {
    this.forwarding = forwarding;
    this.res = forwarding.res;
    this.upstream = upstream;
  }

  send(): void {
    const { request: sent, body, signal } = this.forwarding;
    const headers = forwardedHeaders(sent.headers, this.upstream.serverKey);
    headers["content-length"] = String(body.length);
    const outbound = request({
      host: this.upstream.host,
      port: this.upstream.port,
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

  private readonly onResponse = (response: IncomingMessage): void => {
    this.timings.headers = this.elapsed();
    this.response = response;
    try {
      this.res.writeHead(
        response.statusCode ?? 502,
        withoutHopByHop(response.headers),
      );
    } catch (err) {
      // An upstream status below 100, which Node's client accepts.
      this.abandon(`gateway: ${errorMessage(err)}`, "gateway failed");
      return;
    }
    response.on("data", this.onResponseData);
    response.on("end", this.onResponseEnd);
    response.on("error", this.onResponseError);
  };

  private readonly onResponseData = (chunk: Buffer): void => {
    if (this.responseChunks.length === 0) {
      this.timings.first_byte = this.elapsed();
    }
    this.responseChunks.push(chunk);
    this.res.write(chunk);
    this.returned += chunk.length;
  };

  private readonly onResponseEnd = (): void => {
    this.res.end();
    this.finish();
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

  // 499 is nginx's status for a client that left before it was answered.
  // Destroying the upstream request stops llama-server generating.
  private cut(error: string): void {
    if (this.finished) return;
    this.finish(error, this.res.headersSent ? this.res.statusCode : 499);
    this.outbound?.destroy();
    this.res.destroy();
  }

  // Cleaning up fires the other handlers, so only the first call acts.
  private abandon(error: string, message: string): void {
    if (this.finished) return;
    const answered = this.res.headersSent;
    if (!answered) {
      this.returned = Buffer.byteLength(sendError(this.res, 502, message));
    }
    this.finish(error);
    this.outbound?.destroy();
    if (answered) this.res.destroy();
  }

  private finish(error?: string, status = this.res.statusCode): void {
    if (this.finished) return;
    this.finished = true;
    this.forwarding.signal.removeEventListener("abort", this.onStop);
    const { arrival, request: sent, received, rewrite, body } = this.forwarding;
    logExchange(
      {
        seq: arrival.seq,
        started_at: arrival.startedAt.toISOString(),
        timings_ms: { ...this.timings, end: this.elapsed() },
        bytes: { received, forwarded: body.length, returned: this.returned },
        request: sent,
        rewritten_system_messages: rewrite?.rewrittenIndexes,
        forwarded_body: rewrite?.body,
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
