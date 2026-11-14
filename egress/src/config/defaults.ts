import { fileURLToPath } from 'node:url';
import type { Config } from './ConfigSchema.ts';

export const defaults: Config = {
  EGRESS_HOST: '127.0.0.1',
  EGRESS_PORT: 3948,
  EGRESS_LOG_LEVEL: 'info',
  // The repo's logs folder, from src/config/ or dist/config/.
  EGRESS_LOG_FILE: fileURLToPath(new URL('../../../logs/egress/egress.jsonl', import.meta.url)),
  // The package's certs folder, from src/config/ or dist/config/.
  EGRESS_CA_CERT: fileURLToPath(new URL('../../certs/ca.pem', import.meta.url)),
};
