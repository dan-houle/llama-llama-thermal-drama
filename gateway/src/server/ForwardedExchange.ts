import {
  request,
  type ClientRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { upstreamRequestHeaders } from "../headers/upstreamRequestHeaders.ts";
import { withoutHopByHopHeaders } from "../headers/withoutHopByHopHeaders.ts";
import { errorMessage } from "../log/errorMessage.ts";
import { logExchange } from "../log/logExchange.ts";
import { sendGatewayError } from "./sendGatewayError.ts";
import type { AllowedRequest } from "./types/AllowedRequest.ts";
import type { Upstream } from "./types/Upstream.ts";

export class ForwardedExchange {
  private readonly allowedRequest: AllowedRequest;
  private readonly clientResponse: ServerResponse;
  private readonly upstream: Upstream;
  private readonly timings: {
    upstream_headers?: number;
    upstream_first_byte?: number;
  } = {};
  private readonly upstreamResponseChunks: Buffer[] = [];
  private upstreamRequest: ClientRequest | null = null;
  private upstreamResponse: IncomingMessage | null = null;
  private bytesReturned = 0;
  private finished = false;

  constructor(allowedRequest: AllowedRequest, upstream: Upstream) {
    this.allowedRequest = allowedRequest;
    this.clientResponse = allowedRequest.clientResponse;
    this.upstream = upstream;
  }

  start(): void {
    const { clientRequest, upstreamBody, shutdownSignal } = this.allowedRequest;
    const headers = upstreamRequestHeaders(
      clientRequest.headers,
      this.upstream.key,
    );
    headers["content-length"] = String(upstreamBody.length);
    const upstreamRequest = request({
      host: this.upstream.host,
      port: this.upstream.port,
      method: clientRequest.method,
      path: clientRequest.path,
      headers,
    });
    this.upstreamRequest = upstreamRequest;
    upstreamRequest.on("response", this.onUpstreamResponse);
    upstreamRequest.on("error", this.onUpstreamRequestError);
    this.clientResponse.on("close", this.onClientClose);
    this.clientResponse.on("error", this.onClientError);
    shutdownSignal.addEventListener("abort", this.onGatewayStop);
    upstreamRequest.end(upstreamBody);
  }

  private readonly onUpstreamResponse = (response: IncomingMessage): void => {
    this.timings.upstream_headers = this.msSinceRequestStart();
    this.upstreamResponse = response;
    try {
      this.clientResponse.writeHead(
        response.statusCode ?? 502,
        withoutHopByHopHeaders(response.headers),
      );
    } catch (err) {
      // An upstream status below 100, which Node's client accepts.
      this.endOnUpstreamFailure(
        `gateway: ${errorMessage(err)}`,
        "gateway failed",
      );
      return;
    }
    response.on("data", this.onUpstreamData);
    response.on("end", this.onUpstreamEnd);
    response.on("error", this.onUpstreamResponseError);
  };

  private readonly onUpstreamData = (chunk: Buffer): void => {
    if (this.upstreamResponseChunks.length === 0) {
      this.timings.upstream_first_byte = this.msSinceRequestStart();
    }
    this.upstreamResponseChunks.push(chunk);
    this.clientResponse.write(chunk);
    this.bytesReturned += chunk.length;
  };

  private readonly onUpstreamEnd = (): void => {
    this.clientResponse.end();
    this.logRecordOnce();
  };

  private readonly onUpstreamResponseError = (err: Error): void => {
    this.endOnUpstreamFailure(`upstream response: ${err.message}`, err.message);
  };

  private readonly onUpstreamRequestError = (err: Error): void => {
    this.endOnUpstreamFailure(`upstream request: ${err.message}`, err.message);
  };

  private readonly onClientClose = (): void => {
    this.endOnClientCloseOrShutdown(
      "the client closed the connection before the response ended",
    );
  };

  private readonly onClientError = (err: Error): void => {
    this.endOnClientCloseOrShutdown(`client connection: ${err.message}`);
  };

  private readonly onGatewayStop = (): void => {
    this.endOnClientCloseOrShutdown(
      "the gateway stopped before the response ended",
    );
  };

  // 499 is nginx's status for a client that left before it was answered.
  // Destroying the upstream request stops llama-server generating.
  private endOnClientCloseOrShutdown(reason: string): void {
    if (this.finished) return;
    this.logRecordOnce(
      reason,
      this.clientResponse.headersSent ? this.clientResponse.statusCode : 499,
    );
    this.upstreamRequest?.destroy();
    this.clientResponse.destroy();
  }

  // Cleaning up fires the other handlers, so only the first call acts.
  private endOnUpstreamFailure(reason: string, clientMessage: string): void {
    if (this.finished) return;
    const answered = this.clientResponse.headersSent;
    if (!answered) {
      const answer = sendGatewayError(this.clientResponse, 502, clientMessage);
      this.bytesReturned = Buffer.byteLength(answer);
    }
    this.logRecordOnce(reason);
    this.upstreamRequest?.destroy();
    if (answered) this.clientResponse.destroy();
  }

  private logRecordOnce(
    error?: string,
    status = this.clientResponse.statusCode,
  ): void {
    if (this.finished) return;
    this.finished = true;
    const {
      requestStart,
      clientRequest,
      receivedBytes,
      rewrite,
      upstreamBody,
      shutdownSignal,
    } = this.allowedRequest;
    shutdownSignal.removeEventListener("abort", this.onGatewayStop);
    logExchange(
      {
        seq: requestStart.seq,
        started_at: requestStart.startedAt.toISOString(),
        timings_ms: { ...this.timings, end: this.msSinceRequestStart() },
        bytes: {
          received: receivedBytes,
          forwarded: upstreamBody.length,
          returned: this.bytesReturned,
        },
        request: clientRequest,
        rewritten_system_messages: rewrite?.rewrittenIndexes,
        forwarded_body: rewrite?.body,
        upstream_response:
          this.upstreamResponse === null
            ? undefined
            : {
                status: this.upstreamResponse.statusCode ?? 502,
                headers: this.upstreamResponse.headers,
                body: Buffer.concat(this.upstreamResponseChunks).toString(
                  "utf8",
                ),
              },
        error,
      },
      status,
    );
  }

  private msSinceRequestStart(): number {
    return Math.round(
      performance.now() - this.allowedRequest.requestStart.monotonicStartMs,
    );
  }
}
