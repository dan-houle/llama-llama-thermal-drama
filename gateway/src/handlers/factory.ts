import { createFactory } from 'hono/factory';
import type { GatewayEnv } from './types/GatewayEnv.ts';

// Builds the gateway's middleware and handlers, so each one's context has GatewayEnv's types.
export const factory = createFactory<GatewayEnv>();
