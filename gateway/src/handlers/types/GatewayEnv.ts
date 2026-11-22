import type { HttpBindings } from '@hono/node-server';
import type { Logger } from 'pino';

// Hono Env for the gateway
export type GatewayEnv = {
  Bindings: HttpBindings;
  Variables: { reqId: string; logger: Logger };
};
