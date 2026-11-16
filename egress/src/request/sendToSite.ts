import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { request, type Agent } from 'node:https';
import { finished } from 'node:stream/promises';
import type { Logger } from 'pino';
import { sendText } from '../server/sendText.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { buildSiteRequestOptions } from './buildSiteRequestOptions.ts';
import type { RequestEnding } from './types/RequestEnding.ts';
import { withoutHopByHop } from './withoutHopByHop.ts';

// Sends an allowed request to the site as a new request and streams both bodies. Resolves with how
// it ended. The signal aborts when the client leaves.
export async function sendToSite({
  req,
  res,
  host,
  address,
  siteAgent,
  siteIdleMs,
  signal,
  logger,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  host: string;
  address: string;
  siteAgent: Agent;
  siteIdleMs: number;
  signal: AbortSignal;
  logger: Logger;
}): Promise<RequestEnding> {
  // Partway through a response, Node reports an idle site only as an abort, so this flag lets the
  // line say why.
  let siteIdle = false;
  const siteIdleMessage = `the connection to the site was idle for ${siteIdleMs / 1000} s`;

  let siteResponse: IncomingMessage;
  try {
    const siteRequest = request({
      ...buildSiteRequestOptions({
        host,
        address,
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
      }),
      agent: siteAgent,
      signal,
      timeout: siteIdleMs,
    });

    siteRequest.on('timeout', () => {
      siteIdle = true;
      siteRequest.destroy();
    });

    // An error before the response reaches once() below, and one after it ends the response,
    // which finished() reports. This only keeps a late error from crashing the process.
    siteRequest.on('error', (err: Error) => {
      logger.trace({ host, err }, 'site request error');
    });

    // Leaves the client's request open if the site fails, so the client can still get a 502.
    req.pipe(siteRequest);

    // events.once types every event's arguments as any[]; 'response' passes one IncomingMessage.
    [siteResponse] = (await once(siteRequest, 'response', { signal })) as [IncomingMessage];
  } catch (error) {
    const clientLeft = signal.aborted;

    if (!clientLeft) {
      sendText(res, 502, 'could not reach the site');
    }

    return {
      result: 'failed',
      status: clientLeft ? undefined : 502,
      reason: undefined,
      error: clientLeft ? 'the client left' : siteIdle ? siteIdleMessage : errorMessage(error),
      responseBytes: 0,
    };
  }

  const status = siteResponse.statusCode ?? 502;
  let responseBytes = 0;
  siteResponse.on('data', (chunk: Buffer) => {
    responseBytes += chunk.length;
  });

  try {
    res.writeHead(status, withoutHopByHop(siteResponse.headers));

    // Leaves the client's response open if the site fails, so by the catch below the signal has
    // aborted only if the client left.
    siteResponse.pipe(res);
    await Promise.all([finished(siteResponse), finished(res)]);
  } catch (error) {
    const clientLeft = signal.aborted;
    siteResponse.destroy();
    res.destroy();

    return {
      result: 'failed',
      status,
      reason: undefined,
      error: clientLeft ? 'the client left' : siteIdle ? siteIdleMessage : errorMessage(error),
      responseBytes,
    };
  }

  return { result: 'completed', status, reason: undefined, error: undefined, responseBytes };
}
