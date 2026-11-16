import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { request, type Agent } from 'node:https';
import { finished } from 'node:stream/promises';
import type { Logger } from 'pino';
import { logRequestOutcome } from '../log/logRequestOutcome.ts';
import { sampleBody } from '../log/sampleBody.ts';
import { requestRefusal } from '../policy/requestRefusal.ts';
import { sendText } from '../server/sendText.ts';
import { abortWhenClientLeaves } from '../util/abortWhenClientLeaves.ts';
import { errorMessage } from '../util/errorMessage.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { announcesBody } from './announcesBody.ts';
import { buildSiteRequestOptions } from './buildSiteRequestOptions.ts';
import { refuseRequest } from './refuseRequest.ts';
import { withoutHopByHop } from './withoutHopByHop.ts';

// Refuses one request from a tunnel, or sends it to the site as a new request and streams both
// bodies. Logs it once it has ended.
export async function serveRequest(
  req: IncomingMessage,
  res: ServerResponse,
  host: string,
  address: string,
  sni: string | undefined,
  siteAgent: Agent,
  siteIdleMs: number,
  logger: Logger,
): Promise<void> {
  const startedAt = performance.now();
  const method = req.method ?? '';
  const path = req.url ?? '';
  // req.headers keeps only the first Host.
  const hostHeaders = req.headersDistinct['host'] ?? [];
  const headers = req.headersDistinct;
  const signal = abortWhenClientLeaves(res);
  // Starts the body flowing at the next tick, so refuseRequest and the pipe to the site must each
  // start reading it before this function first awaits.
  const describeBody = sampleBody(req);

  const refusal = requestRefusal({
    connectHost: host,
    sni,
    method,
    target: path,
    hostHeaders,
    // Node's server passes an upgrade here, since nothing listens for 'upgrade'.
    upgrade: req.headers.upgrade !== undefined,
    hasBody: announcesBody(req.headers),
  });
  if (refusal !== null) {
    try {
      await refuseRequest(req, res, refusal);
    } catch (error) {
      logRequestOutcome(logger, {
        result: 'refused',
        host,
        address,
        sni,
        method,
        path,
        headers,
        body: describeBody(),
        status: undefined,
        responseBytes: 0,
        durationMs: millisecondsSince(startedAt),
        reason: refusal,
        error: signal.aborted ? 'the client left' : errorMessage(error),
      });
      return;
    }
    logRequestOutcome(logger, {
      result: 'refused',
      host,
      address,
      sni,
      method,
      path,
      headers,
      body: describeBody(),
      status: 403,
      responseBytes: 0,
      durationMs: millisecondsSince(startedAt),
      reason: refusal,
      error: undefined,
    });
    return;
  }

  // Partway through a response, Node reports an idle site only as an abort, so this flag lets the
  // line say why.
  let siteIdle = false;
  const siteIdleMessage = `the connection to the site was idle for ${siteIdleMs / 1000} s`;

  let siteResponse: IncomingMessage;
  try {
    const siteRequest = request({
      ...buildSiteRequestOptions({ host, address, method, path, headers: req.headers }),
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
    logRequestOutcome(logger, {
      result: 'failed',
      host,
      address,
      sni,
      method,
      path,
      headers,
      body: describeBody(),
      status: clientLeft ? undefined : 502,
      responseBytes: 0,
      durationMs: millisecondsSince(startedAt),
      reason: undefined,
      error: clientLeft ? 'the client left' : siteIdle ? siteIdleMessage : errorMessage(error),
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
    // Leaves the client's response open if the site fails, so by the catch below the signal has
    // aborted only if the client left.
    siteResponse.pipe(res);
    await Promise.all([finished(siteResponse), finished(res)]);
  } catch (error) {
    const clientLeft = signal.aborted;
    siteResponse.destroy();
    res.destroy();
    logRequestOutcome(logger, {
      result: 'failed',
      host,
      address,
      sni,
      method,
      path,
      headers,
      body: describeBody(),
      status,
      responseBytes,
      durationMs: millisecondsSince(startedAt),
      reason: undefined,
      error: clientLeft ? 'the client left' : siteIdle ? siteIdleMessage : errorMessage(error),
    });
    return;
  }
  logRequestOutcome(logger, {
    result: 'completed',
    host,
    address,
    sni,
    method,
    path,
    headers,
    body: describeBody(),
    status,
    responseBytes,
    durationMs: millisecondsSince(startedAt),
    reason: undefined,
    error: undefined,
  });
}
