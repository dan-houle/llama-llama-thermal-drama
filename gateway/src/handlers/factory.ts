import { createFactory } from 'hono/factory';
import type { GatewayEnv } from './types/GatewayEnv.ts';

export const factory = createFactory<GatewayEnv>();
