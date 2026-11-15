import { once } from 'node:events';
import { closeSync, mkdirSync, openSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pino } from 'pino';
import { issueCertificates } from './certs/issueCertificates.ts';
import type { Certificates } from './certs/types/Certificates.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';
import { allowlist } from './policy/allowlist.ts';
import { buildProxyServer } from './server/buildProxyServer.ts';
import { errorMessage } from './util/errorMessage.ts';

const config = resolveConfig(process.env);

// pino opens the log file in a worker and crashes the process if it can't, which can come after
// the proxy is listening. Opening it here first stops the proxy before it serves anything.
try {
  mkdirSync(dirname(config.EGRESS_LOG_FILE), { recursive: true });
  closeSync(openSync(config.EGRESS_LOG_FILE, 'a'));
} catch (err) {
  console.error(`ltd-egress: cannot open EGRESS_LOG_FILE: ${errorMessage(err)}`);
  process.exit(1);
}

const logger = pino(
  buildLoggerOptions({
    logLevel: config.EGRESS_LOG_LEVEL,
    logFile: config.EGRESS_LOG_FILE,
  }),
);

// New at each start. Only the CA's certificate is written out, for clients to trust.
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
    handshakeMs: config.EGRESS_HANDSHAKE_SECONDS * 1000,
    tunnelIdleMs: config.EGRESS_TUNNEL_IDLE_SECONDS * 1000,
    siteIdleMs: config.EGRESS_SITE_IDLE_SECONDS * 1000,
  },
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
  { host: config.EGRESS_HOST, port: config.EGRESS_PORT, caCert: config.EGRESS_CA_CERT },
  'listening',
);

// Open tunnels end with the process. pino writes out its log on exit.
function stop(signal: NodeJS.Signals): void {
  logger.info({ signal }, 'stopping');
  process.exit(0);
}
