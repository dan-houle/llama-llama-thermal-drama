import type { IncomingMessage } from 'node:http';
import type { Logger } from 'pino';
import type { UpstreamRequestOptions } from '../core/upstream/types/UpstreamRequestOptions.ts';
import { logUpstreamRequestOutcome } from './logUpstreamRequestOutcome.ts';
import { requestUpstream } from './requestUpstream.ts';
import type { UpstreamRequestOutcome } from './types/UpstreamRequestOutcome.ts';
import type { UpstreamResult } from './types/UpstreamResult.ts';

/**
 * Sends one request upstream and resolves with how it went, with llama-server's body still
 * arriving if it answered. clientLeftSignal aborts when the client leaves before its response has
 * finished, which drops the request upstream, so llama-server stops working on a prompt nobody is
 * waiting for. The outcome is logged once llama-server's response closes.
 */
export async function sendUpstreamRequest({
  logger,
  clientLeftSignal,
  options,
}: {
  logger: Logger;
  clientLeftSignal: AbortSignal;
  options: UpstreamRequestOptions;
}): Promise<UpstreamResult> {
  const startedAt = performance.now();

  let upstreamResponse: IncomingMessage;
  try {
    upstreamResponse = await requestUpstream(options, clientLeftSignal);
  } catch (error) {
    const clientLeft = clientLeftSignal.aborted;
    logUpstreamRequestOutcome(logger, {
      result: clientLeft ? 'aborted' : 'errored',
      upstreamStatus: undefined,
      upstreamFirstByteTime: undefined,
      upstreamResponseTime: performance.now() - startedAt,
    });
    if (clientLeft) {
      return { result: 'aborted' };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { result: 'failed', message, error };
  }

  // Roughly how long llama-server took to read the prompt.
  const upstreamFirstByteTime = performance.now() - startedAt;
  const upstreamStatus = upstreamResponse.statusCode ?? 502;

  // llama-server refused the gateway's key or Host header, which the client can't fix.
  // llama-server's log names the reason.
  if (upstreamStatus === 401 || upstreamStatus === 403) {
    upstreamResponse.destroy();
    logUpstreamRequestOutcome(logger, {
      result: 'completed',
      upstreamStatus,
      upstreamFirstByteTime,
      upstreamResponseTime: performance.now() - startedAt,
    });
    return { result: 'refused', status: upstreamStatus };
  }

  // complete is false when the response was cut off: by the gateway when the client left, or by
  // llama-server.
  upstreamResponse.once('close', () => {
    let result: UpstreamRequestOutcome['result'] = 'completed';
    if (!upstreamResponse.complete) {
      result = clientLeftSignal.aborted ? 'aborted' : 'errored';
    }
    logUpstreamRequestOutcome(logger, {
      result,
      upstreamStatus,
      upstreamFirstByteTime,
      upstreamResponseTime: performance.now() - startedAt,
    });
  });

  return {
    result: 'answered',
    status: upstreamStatus,
    contentType: upstreamResponse.headers['content-type'],
    body: upstreamResponse,
  };
}
