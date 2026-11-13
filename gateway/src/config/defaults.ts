import { fileURLToPath } from 'node:url';
import type { Config } from './ConfigSchema.ts';

export const defaults: Omit<Config, 'UPSTREAM_API_KEY'> = {
  GATEWAY_HOST: '127.0.0.1',
  GATEWAY_PORT: 9930,
  GATEWAY_CLIENT_TOKEN: 'ltd-sandbox-placeholder', // not a secret
  UPSTREAM_HOST: '127.0.0.1',
  UPSTREAM_PORT: 9931,
  GATEWAY_MAX_BODY_MB: 16,
  GATEWAY_REWRITE_SYSTEM_MESSAGES: true,
  GATEWAY_LOG_LEVEL: 'info',
  // The repo's logs folder, from src/config/ here or dist/config/ once built.
  GATEWAY_LOG_FILE: fileURLToPath(new URL('../../../logs/gateway/gateway.jsonl', import.meta.url)),
};
