import type { HttpBindings } from '@hono/node-server';
import type { Logger } from 'ltd-logger/types/Logger';

export type GatewayEnv = {
  Bindings: HttpBindings;
  Variables: { reqId: string; logger: Logger };
};
