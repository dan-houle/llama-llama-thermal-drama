import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pino } from 'pino';
import { issueCertificates } from './certs/issueCertificates.ts';
import type { Certificates } from './certs/types/Certificates.ts';
import { resolveConfig } from './config/resolveConfig.ts';
import { buildLoggerOptions } from './log/buildLoggerOptions.ts';
import { allowedHosts } from './policy/allowedHosts.ts';
import { buildProxyServer } from './server/buildProxyServer.ts';

const config = resolveConfig(process.env);

const logger = pino(
  buildLoggerOptions({
    logLevel: config.EGRESS_LOG_LEVEL,
    logFile: config.EGRESS_LOG_FILE,
  }),
);

// New at each start. Only the CA's certificate is written out, for clients to trust.
let certificates: Certificates;
try {
  certificates = issueCertificates([...allowedHosts]);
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
