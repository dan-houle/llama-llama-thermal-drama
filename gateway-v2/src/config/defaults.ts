import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Config } from './ConfigSchema.ts';

export const defaults: Config = {
  GATEWAY_PORT: 9929,
  GATEWAY_CLIENT_TOKEN: 'ltd-sandbox-placeholder', // not a secret
  UPSTREAM_HOST: '127.0.0.1',
  UPSTREAM_PORT: 9931,
  UPSTREAM_KEY_FILE: join(homedir(), '.config', 'ltd', 'llama-api-key'),
  GATEWAY_MAX_BODY_MB: 16,
  GATEWAY_REWRITE_SYSTEM_MESSAGES: true,
  GATEWAY_LOG_LEVEL: 'info',
};
