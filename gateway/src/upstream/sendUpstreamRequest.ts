import type { IncomingMessage } from 'node:http';
import type { FastifyReply } from 'fastify';
import { logUpstreamRequestOutcome } from '../log/logUpstreamRequestOutcome.ts';
import { abortWhenClientLeaves } from './abortWhenClientLeaves.ts';
import { requestUpstream } from './requestUpstream.ts';
import type { UpstreamRequestOptions } from './types/UpstreamRequestOptions.ts';
import type { UpstreamRequestOutcome } from './types/UpstreamRequestOutcome.ts';

/**
 * Sends one request upstream and streams its response back to the client as it arrives.
 */
export async function sendUpstreamRequest(
  reply: FastifyReply,
  options: UpstreamRequestOptions,
): Promise<FastifyReply> {
  const signal = abortWhenClientLeaves(reply.raw);
  const startedAt = performance.now();

  let upstreamResponse: IncomingMessage;
  try {
    upstreamResponse = await requestUpstream(options, signal);
  } catch (error) {
    const clientLeft = signal.aborted;
    logUpstreamRequestOutcome(reply.log, {
      result: clientLeft ? 'aborted' : 'errored',
      upstreamStatus: undefined,
      upstreamFirstByteTime: undefined,
      upstreamResponseTime: performance.now() - startedAt,
    });

    // The client left, so there's no one to answer.
    if (clientLeft) {
      return reply;
    }
    reply.code(502);
    throw error;
  }

  // Roughly how long llama-server took to read the prompt.
  const upstreamFirstByteTime = performance.now() - startedAt;
  const upstreamStatus = upstreamResponse.statusCode ?? 502;

  // llama-server refused the gateway itself, for its key or its Host header, which the client
  // can't fix. llama-server's log names the reason.
  if (upstreamStatus === 401 || upstreamStatus === 403) {
    upstreamResponse.destroy();
    logUpstreamRequestOutcome(reply.log, {
      result: 'completed',
      upstreamStatus,
      upstreamFirstByteTime,
      upstreamResponseTime: performance.now() - startedAt,
    });
    reply.code(502);
    throw new Error(`upstream refused the gateway's request with ${upstreamStatus}`);
  }

  // complete is false when the response was cut off: by the gateway when the client left, or by
  // llama-server.
  upstreamResponse.once('close', () => {
    let result: UpstreamRequestOutcome['result'] = 'completed';
    if (!upstreamResponse.complete) {
      result = signal.aborted ? 'aborted' : 'errored';
    }
    logUpstreamRequestOutcome(reply.log, {
      result,
      upstreamStatus,
      upstreamFirstByteTime,
      upstreamResponseTime: performance.now() - startedAt,
    });
  });

  // Errors go to the client as they are.
  const contentType = upstreamResponse.headers['content-type'];
  if (contentType !== undefined) {
    reply.header('content-type', contentType);
  }
  return reply.code(upstreamStatus).send(upstreamResponse);
}
