import type { Context, Next } from 'hono';
import { isKnownHost } from '../core/request/isKnownHost.ts';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// An unknown host gets the same answer as an unknown path.
export async function rejectUnknownHosts(
  c: Context<GatewayEnv>,
  next: Next,
): Promise<Response | void> {
  if (!isKnownHost(c.req.header('host'))) {
    return c.notFound();
  }
  return next();
}
