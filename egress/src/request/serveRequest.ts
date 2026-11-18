import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Agent } from 'node:https';
import type { Logger } from 'pino';
import { BodySampler } from '../log/BodySampler.ts';
import { logRequestOutcome } from '../log/logRequestOutcome.ts';
import { requestRefusalReason } from '../policy/requestRefusalReason.ts';
import { abortWhenClientLeaves } from '../util/abortWhenClientLeaves.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { hasSupportedTransferEncoding } from './hasSupportedTransferEncoding.ts';
import { refuseRequest } from './refuseRequest.ts';
import { requestHasBody } from './requestHasBody.ts';
import { sendToSite } from './sendToSite.ts';
import type { RequestEnding } from './types/RequestEnding.ts';

// Checks one request from a tunnel, then refuses it or sends it to the site. Logs it once it has
// ended.
export async function serveRequest({
  req,
  res,
  connectHost,
  siteIpAddress,
  sni,
  siteAgent,
  siteIdleTimeoutMs,
  logger,
  requestInProgress,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  connectHost: string;
  siteIpAddress: string;
  sni: string | undefined;
  siteAgent: Agent;
  siteIdleTimeoutMs: number;
  logger: Logger;
  requestInProgress: boolean;
}): Promise<void> {
  const startedAt = performance.now();
  const method = req.method ?? '';
  const requestTarget = req.url ?? '';
  const refusalReason = requestRefusalReason({
    connectHost,
    requestInProgress,
    sni,
    method,
    requestTarget,
    // req.headers keeps only the first Host.
    hostHeaders: req.headersDistinct['host'] ?? [],
    // Node's server passes an upgrade here, since nothing listens for 'upgrade'.
    hasUpgradeHeader: req.headers.upgrade !== undefined,
    hasBody: requestHasBody(req.headers),
  });

  // An overlap closes the tunnel immediately; never drain or queue its body.
  if (requestInProgress) {
    logRequestOutcome(logger, {
      result: 'refused',
      status: undefined,
      reason: refusalReason ?? undefined,
      error: undefined,
      responseBytes: 0,
      method,
      connectHost,
      requestTarget,
      durationMs: millisecondsSince(startedAt),
      sni,
      siteIpAddress,
      headers: req.headersDistinct,
      body: undefined,
    });
    return;
  }

  const clientLeftSignal = abortWhenClientLeaves(res);
  const bodySampler = new BodySampler(req);
  let ending: RequestEnding;
  if (refusalReason !== null) {
    ending = await refuseRequest({
      req,
      res,
      status: 403,
      reason: refusalReason,
      clientLeftSignal,
    });
  } else if (!hasSupportedTransferEncoding(req.headers['transfer-encoding'])) {
    ending = await refuseRequest({
      req,
      res,
      status: 501,
      reason: 'unsupported transfer coding',
      clientLeftSignal,
    });
  } else {
    ending = await sendToSite({
      req,
      res,
      connectHost,
      siteIpAddress,
      siteAgent,
      siteIdleTimeoutMs,
      clientLeftSignal,
      logger,
    });
  }

  logRequestOutcome(logger, {
    ...ending,
    method,
    connectHost,
    requestTarget,
    durationMs: millisecondsSince(startedAt),
    sni,
    siteIpAddress,
    headers: req.headersDistinct,
    body: bodySampler.snapshot(),
  });
}
