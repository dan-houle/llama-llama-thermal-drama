import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler, Next } from 'hono';
import type { Logger } from 'pino';
import { clientRequestHeaderFields } from '../core/log/clientRequestHeaderFields.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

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

    // Listens before the route runs, since a client can leave while it waits for llama-server.
    // node-server's response closes once a streamed body has been sent.
    const { outgoing } = c.env;
    outgoing.once('close', () => {
      const responseTime = performance.now() - startedAt;
      if (outgoing.writableFinished) {
        requestLogger.info(
          { res: { statusCode: c.res.status }, responseTime },
          'request completed',
        );
      } else {
        requestLogger.info({ responseTime }, 'client left');
      }
    });

    await next();
  };
}
