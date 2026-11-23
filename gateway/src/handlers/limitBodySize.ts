import type { Context, MiddlewareHandler, Next } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// Getting c.req.raw.body, as bodyLimit() does first, makes @hono/node-server close the connection
// 500 ms after any answer given before the body has been read. So a body with Content-Length is
// checked from the header alone, and node-server reads off the rest of a refused one and keeps the
// connection.
export function limitBodySize(maxBytes: number): MiddlewareHandler<GatewayEnv> {
  const limitBodyWithoutLength = bodyLimit({ maxSize: maxBytes });

  return async function checkBodySize(
    c: Context<GatewayEnv>,
    next: Next,
  ): Promise<Response | void> {
    const contentLength = c.req.header('content-length');

    if (contentLength === undefined) {
      return limitBodyWithoutLength(c, next);
    }

    if (Number(contentLength) > maxBytes) {
      throw new HTTPException(413, { message: 'Payload Too Large' });
    }

    await next();
  };
}
