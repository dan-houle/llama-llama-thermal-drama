import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { request, type Agent } from 'node:https';
import { finished } from 'node:stream/promises';
import type { Logger } from 'pino';
import { sendProxyAnswer } from '../server/sendProxyAnswer.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { buildSiteRequestOptions } from './buildSiteRequestOptions.ts';
import type { RequestEnding } from './types/RequestEnding.ts';
import { withoutHopByHopHeaders } from './withoutHopByHopHeaders.ts';

// Sends an allowed request to the site as a new request and streams both bodies. Resolves with how
// it ended.
export async function sendToSite({
  req,
  res,
  connectHost,
  siteIpAddress,
  siteAgent,
  siteIdleTimeoutMs,
  clientLeftSignal,
  logger,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  connectHost: string;
  siteIpAddress: string;
  siteAgent: Agent;
  siteIdleTimeoutMs: number;
  clientLeftSignal: AbortSignal;
  logger: Logger;
}): Promise<RequestEnding> {
  // Partway through a response, Node reports an idle site only as an abort, so this flag lets the
  // line say why.
  let siteIdleTimedOut = false;
  const siteIdleMessage = `the connection to the site was idle for ${siteIdleTimeoutMs / 1000} s`;

  let siteResponse: IncomingMessage;
  try {
    const siteRequest = request({
      ...buildSiteRequestOptions({
        connectHost,
        siteIpAddress,
        method: req.method ?? '',
        requestTarget: req.url ?? '',
        headers: req.headers,
      }),
      agent: siteAgent,
      signal: clientLeftSignal,
      timeout: siteIdleTimeoutMs,
    });

    siteRequest.on('timeout', () => {
      siteIdleTimedOut = true;
      siteRequest.destroy();
    });

    // An error before the response reaches once() below, and one after it ends the response,
    // which finished() reports. This only keeps a late error from crashing the process.
    siteRequest.on('error', (err: Error) => {
      logger.trace({ host: connectHost, err }, 'site request error');
    });

    // Leaves the client's request open if the site fails, so the client can still get a 502.
    req.pipe(siteRequest);

    // events.once types every event's arguments as any[]; 'response' passes one IncomingMessage.
    [siteResponse] = (await once(siteRequest, 'response', { signal: clientLeftSignal })) as [
      IncomingMessage,
    ];
  } catch (error) {
    const clientLeft = clientLeftSignal.aborted;

    if (!clientLeft) {
      sendProxyAnswer(res, 502, 'could not reach the site');
    }

    return {
      result: 'failed',
      status: clientLeft ? undefined : 502,
      reason: undefined,
      error: clientLeft
        ? 'the client left'
        : siteIdleTimedOut
          ? siteIdleMessage
          : errorMessage(error),
      responseBytes: 0,
    };
  }

  const status = siteResponse.statusCode ?? 502;
  let responseBytes = 0;
  siteResponse.on('data', (chunk: Buffer) => {
    responseBytes += chunk.length;
  });

  try {
    res.writeHead(status, withoutHopByHopHeaders(siteResponse.headers));

    // Leaves the client's response open if the site fails, so by the catch below the signal has
    // aborted only if the client left.
    siteResponse.pipe(res);
    await Promise.all([finished(siteResponse), finished(res)]);
  } catch (error) {
    const clientLeft = clientLeftSignal.aborted;
    siteResponse.destroy();
    res.destroy();

    return {
      result: 'failed',
      status,
      reason: undefined,
      error: clientLeft
        ? 'the client left'
        : siteIdleTimedOut
          ? siteIdleMessage
          : errorMessage(error),
      responseBytes,
    };
  }

  return { result: 'completed', status, reason: undefined, error: undefined, responseBytes };
}
