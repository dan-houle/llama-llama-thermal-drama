import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { request } from 'node:https';
import { pipeline } from 'node:stream/promises';
import type { Logger } from 'pino';
import { logRequestOutcome } from '../log/logRequestOutcome.ts';
import { sendText } from '../server/sendText.ts';
import { abortWhenClientLeaves } from '../util/abortWhenClientLeaves.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { buildSiteRequestOptions } from './buildSiteRequestOptions.ts';
import { withoutHopByHop } from './withoutHopByHop.ts';

// Sends one request from a tunnel to the site as a new request, streams both bodies, and logs it
// once it has ended.
export async function forwardRequest(
  req: IncomingMessage,
  res: ServerResponse,
  host: string,
  logger: Logger,
): Promise<void> {
  const startedAt = performance.now();
  const method = req.method ?? '';
  const path = req.url ?? '';
  const signal = abortWhenClientLeaves(res);

  let siteResponse: IncomingMessage;
  try {
    const siteRequest = request({
      ...buildSiteRequestOptions({ host, method, path, headers: req.headers }),
      signal,
    });
    // An error before the response reaches once() below, and one after it ends the response,
    // which the pipeline reports. This only keeps a late error from crashing the process.
    siteRequest.on('error', (err: Error) => {
      logger.trace({ err, host }, 'site request error');
    });
    // pipe(), unlike pipeline(), leaves the client's request open when the site fails, so the
    // client can still get a 502.
    req.pipe(siteRequest);
    // events.once types every event's arguments as any[]; 'response' passes one IncomingMessage.
    [siteResponse] = (await once(siteRequest, 'response', { signal })) as [IncomingMessage];
  } catch (error) {
    // No answer if the client has left: there's no one to send it to.
    const status = signal.aborted ? undefined : 502;
    if (status !== undefined) {
      sendText(res, status, 'could not reach the site');
    }
    logRequestOutcome(logger, {
      result: 'failed',
      host,
      method,
      path,
      status,
      responseBytes: 0,
      durationMs: millisecondsSince(startedAt),
      error: errorMessage(error),
    });
    return;
  }

  const status = siteResponse.statusCode ?? 502;
  let responseBytes = 0;
  siteResponse.on('data', (chunk: Buffer) => {
    responseBytes += chunk.length;
  });
  try {
    res.writeHead(status, withoutHopByHop(siteResponse.headers));
    await pipeline(siteResponse, res);
  } catch (error) {
    // Cuts off the client's response. pipeline has already done this if it was what failed.
    siteResponse.destroy();
    res.destroy();
    logRequestOutcome(logger, {
      result: 'failed',
      host,
      method,
      path,
      status,
      responseBytes,
      durationMs: millisecondsSince(startedAt),
      error: errorMessage(error),
    });
    return;
  }
  logRequestOutcome(logger, {
    result: 'completed',
    host,
    method,
    path,
    status,
    responseBytes,
    durationMs: millisecondsSince(startedAt),
    error: undefined,
  });
}
