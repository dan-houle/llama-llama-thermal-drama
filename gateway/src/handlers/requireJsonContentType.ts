import type { Context, Next } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { isJsonContentType } from '../core/request/isJsonContentType.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

export async function requireJsonContentType(c: Context<GatewayEnv>, next: Next): Promise<void> {
  const contentType = c.req.header('content-type');

  if (!isJsonContentType(contentType)) {
    throw new HTTPException(415, { message: 'Content-Type must be application/json' });
  }

  await next();
}
