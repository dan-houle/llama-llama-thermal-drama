import { fileURLToPath } from 'node:url';
import type { Config } from './ConfigSchema.ts';

export const defaults: Config = {
  EGRESS_HOST: '127.0.0.1',
  EGRESS_PORT: 3948,
  // A guess well above npm's 15 connections per host, across two sessions.
  EGRESS_MAX_CONNECTIONS: 256,
  EGRESS_HANDSHAKE_SECONDS: 10,
  // Longer than the site's limit, so a request that stalls is ended by that limit and its record
  // says so.
  EGRESS_TUNNEL_IDLE_SECONDS: 600,
  // GitHub went quiet for over 5 s while building a shallow clone's pack, and under 30 s for all of
  // nodejs/node's history (2026-11-15).
  EGRESS_SITE_IDLE_SECONDS: 120,
  EGRESS_LOG_LEVEL: 'info',
  // The repo's logs folder, from src/config/ or dist/config/.
  EGRESS_LOG_FILE: fileURLToPath(new URL('../../../logs/egress/egress.jsonl', import.meta.url)),
  // The package's certs folder, from src/config/ or dist/config/.
  EGRESS_CA_CERT: fileURLToPath(new URL('../../certs/ca.pem', import.meta.url)),
};
