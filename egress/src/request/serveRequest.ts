import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Agent } from 'node:https';
import type { Logger } from 'pino';
import { logRequestOutcome } from '../log/logRequestOutcome.ts';
import { sampleBody } from '../log/sampleBody.ts';
import { requestRefusal } from '../policy/requestRefusal.ts';
import { abortWhenClientLeaves } from '../util/abortWhenClientLeaves.ts';
import { millisecondsSince } from '../util/millisecondsSince.ts';
import { bodyFollows } from './bodyFollows.ts';
import { refuseRequest } from './refuseRequest.ts';
import { sendToSite } from './sendToSite.ts';

// Checks one request from a tunnel, then refuses it or sends it to the site. Logs it once it has
// ended.
export async function serveRequest({
  req,
  res,
  host,
  address,
  sni,
  siteAgent,
  siteIdleMs,
  logger,
}: {
  req: IncomingMessage;
  res: ServerResponse;
  host: string;
  address: string;
  sni: string | undefined;
  siteAgent: Agent;
  siteIdleMs: number;
  logger: Logger;
}): Promise<void> {
  const startedAt = performance.now();
  const method = req.method ?? '';
  const path = req.url ?? '';
  const signal = abortWhenClientLeaves(res);

  // Starts the body flowing at the next tick, so refuseRequest and sendToSite must each start
  // reading it before they first await.
  const describeBody = sampleBody(req);

  const refusal = requestRefusal({
    connectHost: host,
    sni,
    method,
    target: path,
    // req.headers keeps only the first Host.
    hostHeaders: req.headersDistinct['host'] ?? [],
    // Node's server passes an upgrade here, since nothing listens for 'upgrade'.
    upgrade: req.headers.upgrade !== undefined,
    hasBody: bodyFollows(req.headers),
  });

  const ending =
    refusal === null
      ? await sendToSite({ req, res, host, address, siteAgent, siteIdleMs, signal, logger })
      : await refuseRequest({ req, res, reason: refusal, signal });

  logRequestOutcome(logger, {
    ...ending,
    method,
    host,
    path,
    durationMs: millisecondsSince(startedAt),
    sni,
    address,
    headers: req.headersDistinct,
    body: describeBody(),
  });
}
