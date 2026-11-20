import { once } from 'node:events';
import { createWriteStream, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { issueCertificates } from './certs/issueCertificates.ts';
import type { Certificates } from './certs/types/Certificates.ts';
import type { Config } from './config/ConfigSchema.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import { formatConsoleLine } from './log/formatConsoleLine.ts';
import { formatJsonLine } from './log/formatJsonLine.ts';
import { Logger } from './log/Logger.ts';
import { redactKeys } from './log/redactKeys.ts';
import { credentialHeaders } from './policy/credentialHeaders.ts';
import { parseAllowlist } from './policy/parseAllowlist.ts';
import type { Allowlist } from './policy/types/Allowlist.ts';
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
let logFileDescriptor: number;
try {
  mkdirSync(dirname(config.EGRESS_LOG_FILE), { recursive: true });
  logFileDescriptor = openSync(config.EGRESS_LOG_FILE, 'a');
} catch (err) {
  console.error(`ltd-egress: cannot open EGRESS_LOG_FILE: ${errorMessage(err)}`);
  process.exit(1);
}

const logger = new Logger({
  destinations: [
    {
      stream: process.stdout,
      level: config.EGRESS_STDOUT_LOG_LEVEL,
      format: formatConsoleLine,
    },
    {
      stream: createWriteStream(config.EGRESS_LOG_FILE, { fd: logFileDescriptor }),
      level: config.EGRESS_LOG_LEVEL,
      format: formatJsonLine,
    },
  ],
  sanitizeFields: (fields) => redactKeys({ fields, keys: credentialHeaders }),
});

// Each exit waits for the log, since process.exit drops lines still queued.
let allowlist: Allowlist;
try {
  allowlist = parseAllowlist(readFileSync(config.EGRESS_ALLOWLIST_FILE, 'utf8'));
} catch (err) {
  logger.fatal({ allowlistFile: config.EGRESS_ALLOWLIST_FILE, err }, 'cannot load the allowlist');
  await logger.flush();
  process.exit(1);
}

let certificates: Certificates;
try {
  certificates = issueCertificates([...allowlist.keys()]);
  mkdirSync(dirname(config.EGRESS_CA_CERT), { recursive: true });
  writeFileSync(config.EGRESS_CA_CERT, certificates.caCert);
} catch (err) {
  logger.fatal({ err }, 'cannot make the certificates');
  await logger.flush();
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
  await logger.flush();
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
function stop(signal: NodeJS.Signals): void {
  server.getConnections(async (_error, openConnections) => {
    logger.info({ signal, openConnections }, 'stopping');
    await logger.flush();
    process.exit(0);
  });
}
