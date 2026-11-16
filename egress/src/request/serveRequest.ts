import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Agent } from 'node:https';
import type { Logger } from 'pino';
import { logRequestOutcome } from '../log/logRequestOutcome.ts';
import { startBodySample } from '../log/startBodySample.ts';
import { requestRefusalReason } from '../policy/requestRefusalReason.ts';
import { abortWhenClientLeaves } from '../util/abortWhenClientLeaves.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { refuseRequest } from './refuseRequest.ts';
import { requestHasBody } from './requestHasBody.ts';
import { sendToSite } from './sendToSite.ts';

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
}: {
  req: IncomingMessage;
  res: ServerResponse;
  connectHost: string;
  siteIpAddress: string;
  sni: string | undefined;
  siteAgent: Agent;
  siteIdleTimeoutMs: number;
  logger: Logger;
}): Promise<void> {
  const startedAt = performance.now();
  const method = req.method ?? '';
  const requestTarget = req.url ?? '';
  const clientLeftSignal = abortWhenClientLeaves(res);

  // Starts the body flowing at the next tick, so sendToSite must start reading it before it first
  // awaits.
  const getBodySample = startBodySample(req);

  const refusalReason = requestRefusalReason({
    connectHost,
    sni,
    method,
    requestTarget,
    // req.headers keeps only the first Host.
    hostHeaders: req.headersDistinct['host'] ?? [],
    // Node's server passes an upgrade here, since nothing listens for 'upgrade'.
    hasUpgradeHeader: req.headers.upgrade !== undefined,
    hasBody: requestHasBody(req.headers),
  });

  const ending =
    refusalReason === null
      ? await sendToSite({
          req,
          res,
          connectHost,
          siteIpAddress,
          siteAgent,
          siteIdleTimeoutMs,
          clientLeftSignal,
          logger,
        })
      : await refuseRequest({ req, res, reason: refusalReason, clientLeftSignal });

  logRequestOutcome(logger, {
    ...ending,
    method,
    connectHost,
    requestTarget,
    durationMs: millisecondsSince(startedAt),
    sni,
    siteIpAddress,
    headers: req.headersDistinct,
    body: getBodySample(),
  });
}
