import { once } from 'node:events';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pino } from 'pino';
import { issueCertificates } from './certs/issueCertificates.ts';
import type { Certificates } from './certs/types/Certificates.ts';
import type { Config } from './config/ConfigSchema.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';
import type { Allowlist } from './policy/AllowlistSchema.ts';
import { parseAllowlist } from './policy/parseAllowlist.ts';
import { buildProxyServer } from './server/buildProxyServer.ts';
import { errorMessage } from './util/errorMessage.ts';

// The logger's level and file come from the config, so this failure goes to stderr.
let config: Config;
try {
  config = resolveConfig(process.env);
} catch (err) {
  console.error(`ltd-egress: ${errorMessage(err)}`);
  process.exit(1);
}

// try to open the log file at startup so the process crashes early instead of after listening
try {
  mkdirSync(dirname(config.EGRESS_LOG_FILE), { recursive: true });
  closeSync(openSync(config.EGRESS_LOG_FILE, 'a'));
} catch (err) {
  console.error(`ltd-egress: cannot open EGRESS_LOG_FILE: ${errorMessage(err)}`);
  process.exit(1);
}

const logger = pino(
  buildLoggerOptions({
    level: config.EGRESS_LOG_LEVEL,
    file: config.EGRESS_LOG_FILE,
  }),
);

let allowlist: Allowlist;
try {
  allowlist = parseAllowlist(readFileSync(config.EGRESS_ALLOWLIST_FILE, 'utf8'));
} catch (err) {
  logger.fatal({ allowlistFile: config.EGRESS_ALLOWLIST_FILE, err }, 'cannot load the allowlist');
  process.exit(1);
}

let certificates: Certificates;
try {
  certificates = issueCertificates([...allowlist.keys()]);
  mkdirSync(dirname(config.EGRESS_CA_CERT), { recursive: true });
  writeFileSync(config.EGRESS_CA_CERT, certificates.caCert);
} catch (err) {
  logger.fatal({ err }, 'cannot make the certificates');
  process.exit(1);
}

const server = buildProxyServer({
  logger,
  leafCert: certificates.leafCert,
  leafKey: certificates.leafKey,
  maxConnections: config.EGRESS_MAX_CONNECTIONS,
  timeouts: {
    handshakeTimeoutMs: config.EGRESS_HANDSHAKE_SECONDS * 1000,
    requestHeadTimeoutMs: config.EGRESS_REQUEST_HEAD_SECONDS * 1000,
    tunnelIdleTimeoutMs: config.EGRESS_TUNNEL_IDLE_SECONDS * 1000,
    siteIdleTimeoutMs: config.EGRESS_SITE_IDLE_SECONDS * 1000,
  },
  allowlist,
});

process.once('SIGINT', stop);
process.once('SIGTERM', stop);

try {
  server.listen(config.EGRESS_PORT, config.EGRESS_HOST);
  await once(server, 'listening');
} catch (err) {
  logger.fatal({ err }, 'cannot listen');
  process.exit(1);
}

logger.info(
  {
    host: config.EGRESS_HOST,
    port: config.EGRESS_PORT,
    caCert: config.EGRESS_CA_CERT,
    allowlistFile: config.EGRESS_ALLOWLIST_FILE,
  },
  'listening',
);

// Open tunnels end with the process, unlogged, so the line says how many connections were open.
// pino writes out its log on exit.
function stop(signal: NodeJS.Signals): void {
  server.getConnections((_error, openConnections) => {
    logger.info({ signal, openConnections }, 'stopping');
    process.exit(0);
  });
}
