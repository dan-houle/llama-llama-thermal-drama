import { randomUUIDv7 } from 'node:crypto';
import type { Context, Next } from 'hono';
import type { GatewayEnv } from './types/GatewayEnv.ts';

export async function assignRequestId(c: Context<GatewayEnv>, next: Next): Promise<void> {
  c.set('reqId', randomUUIDv7());
  await next();
}
