import { fileURLToPath } from 'node:url';
import type { Config } from './ConfigSchema.ts';

export const defaults: Config = {
  EGRESS_HOST: '127.0.0.1',
  EGRESS_PORT: 3948,
  // A guess well above npm's 15 connections per host, across two sessions.
  EGRESS_MAX_CONNECTIONS: 256,
  EGRESS_HANDSHAKE_SECONDS: 10,
  // Node's own limit on a server that listens.
  EGRESS_REQUEST_HEAD_SECONDS: 60,
  // Longer than the site's limit, so a request that stalls is ended by that limit and its record
  // says so.
  EGRESS_TUNNEL_IDLE_SECONDS: 600,
  // GitHub went quiet for over 5 s while building a clone's pack, but under 30 s even for all of
  // nodejs/node's history.
  EGRESS_SITE_IDLE_SECONDS: 120,
  EGRESS_LOG_LEVEL: 'info',
  EGRESS_STDOUT_LOG_LEVEL: 'info',
  // The repo's logs folder and the package's certs and allowlists folders, from src/config/ or
  // dist/config/.
  EGRESS_LOG_FILE: fileURLToPath(new URL('../../../logs/egress/egress.jsonl', import.meta.url)),
  EGRESS_CA_CERT: fileURLToPath(new URL('../../certs/ca.pem', import.meta.url)),
  EGRESS_ALLOWLIST_FILE: fileURLToPath(new URL('../../allowlists/allowlist.json', import.meta.url)),
};
