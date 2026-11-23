import type { HttpBindings } from '@hono/node-server';
import type { Logger } from 'pino';

export type GatewayEnv = {
  Bindings: HttpBindings;
  Variables: { reqId: string; logger: Logger };
};
