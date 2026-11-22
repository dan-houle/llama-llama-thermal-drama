import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler, Next } from 'hono';
import type { Logger } from 'pino';
import { clientRequestHeaderFields } from '../core/log/clientRequestHeaderFields.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

/**
 * Gives each request a logger whose lines carry its reqId, and logs the request and its answer. The
 * answer is logged when the route returns it, before a streamed body is sent, so responseTime ends
 * there; the upstream request's line has the whole time.
 */
export function logRequests(logger: Logger): MiddlewareHandler<GatewayEnv> {
  return async function logRequest(c: Context<GatewayEnv>, next: Next): Promise<void> {
    const requestLogger = logger.child({ reqId: c.var.reqId });
    c.set('logger', requestLogger);

    const startedAt = performance.now();
    const { remote } = getConnInfo(c);

    requestLogger.info(
      {
        req: {
          method: c.req.method,
          url: c.env.incoming.url,
          host: c.req.header('host'),
          remoteAddress: remote.address,
          remotePort: remote.port,
        },
      },
      'incoming request',
    );

    requestLogger.debug(clientRequestHeaderFields(c.req.header()), 'client request');

    await next();

    const responseTime = performance.now() - startedAt;

    if (c.req.raw.signal.aborted) {
      requestLogger.info({ responseTime }, 'client left');
      return;
    }

    requestLogger.info({ res: { statusCode: c.res.status }, responseTime }, 'request completed');
  };
}
