import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler, Next } from 'hono';
import type { Logger } from 'ltd-logger/types/Logger';
import { clientRequestHeaderFields } from '../core/log/clientRequestHeaderFields.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// The code after this logs through c.var.logger, and passes c.var.reqId in each call's fields.
export function logRequests(logger: Logger): MiddlewareHandler<GatewayEnv> {
  return async function logRequest(c: Context<GatewayEnv>, next: Next): Promise<void> {
    const { reqId } = c.var;
    c.set('logger', logger);

    const startedAt = performance.now();
    const { remote } = getConnInfo(c);

    logger.info(
      {
        reqId,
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

    logger.debug({ reqId, ...clientRequestHeaderFields(c.req.header()) }, 'client request');

    // Listens before the route runs, since a client can leave while it waits for llama-server.
    // node-server's response closes once a streamed body has been sent.
    const { outgoing } = c.env;
    outgoing.once('close', () => {
      const responseTime = performance.now() - startedAt;
      if (outgoing.writableFinished) {
        logger.info(
          { reqId, res: { statusCode: c.res.status }, responseTime },
          'request completed',
        );
      } else {
        logger.info({ reqId, responseTime }, 'client left');
      }
    });

    await next();
  };
}
