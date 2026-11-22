import type { HttpBindings } from '@hono/node-server';
import type { RequestIdVariables } from 'hono/request-id';
import type { Logger } from 'pino';

// What a request's context holds: node-server's request and response, the request's ID, and its
// logger.
export type GatewayEnv = {
  Bindings: HttpBindings;
  Variables: RequestIdVariables & { logger: Logger };
};
