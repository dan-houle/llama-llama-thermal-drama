import { once } from "node:events";
import { request, type IncomingMessage } from "node:http";
import type { FastifyReply } from "fastify";
import type { UpstreamRequestOptions } from "./types/UpstreamRequestOptions.ts";

// Sends one request upstream and streams its response back to the client as
// it arrives.
export async function sendUpstreamRequest(
  reply: FastifyReply,
  options: UpstreamRequestOptions,
): Promise<FastifyReply> {
  const abortController = new AbortController();

  // The response closes once it's finished, or as soon as the client leaves.
  // The gateway will stop reading the response, but we need to tell the
  // upstream server to abort, or it will continue to process for a potentially
  // long prompt.
  reply.raw.once("close", () => {
    if (!reply.raw.writableFinished) {
      abortController.abort();
    }
  });

  const outgoing = request({
    host: options.host,
    port: options.port,
    method: "POST",
    path: options.path,
    headers: options.headers,
    signal: abortController.signal,
  });
  outgoing.end(options.body);

  let upstreamResponse: IncomingMessage;

  try {
    [upstreamResponse] = await once(outgoing, "response", {
      signal: abortController.signal,
    });

    // await the first bytes arriving from the upstreamResponse before
    // sending a response. Fastify throws if a client leaves before the
    // first bytes
    await once(upstreamResponse, "readable", {
      signal: abortController.signal,
    });
  } catch (error) {
    // The client left, so there's no one to answer.
    if (abortController.signal.aborted) {
      reply.log.info("client left before upstream answered");
      return reply;
    }
    reply.code(502);
    throw error;
  }

  const status = upstreamResponse.statusCode ?? 502;

  // The gateway's key was refused, which the client can't fix
  if (status === 401 || status === 403) {
    upstreamResponse.destroy();
    reply.code(502);
    throw new Error(`upstream refused the gateway's key with ${status}`);
  }

  // Other errors go to the client as they are
  if (status >= 300) {
    reply.log.warn({ status }, "upstream answered with an error");
  }

  const contentType = upstreamResponse.headers["content-type"];
  if (contentType !== undefined) {
    reply.header("content-type", contentType);
  }
  return reply.code(status).send(upstreamResponse);
}
