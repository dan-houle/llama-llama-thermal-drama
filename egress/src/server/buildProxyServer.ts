import { createServer, type Server } from 'node:http';
import { createSecureContext } from 'node:tls';
import type { Logger } from 'pino';
import { serveTunnel } from '../tunnel/serveTunnel.ts';
import { refusePlainRequest } from './refusePlainRequest.ts';

export function buildProxyServer(options: {
  logger: Logger;
  leafCert: string;
  leafKey: string;
}): Server {
  const { logger, leafCert, leafKey } = options;
  // One for every tunnel, since the leaf names every allowed host.
  const secureContext = createSecureContext({ cert: leafCert, key: leafKey });

  // Off, so a request without a Host header reaches the refusal and its log line, not Node's 400.
  const server = createServer({ requireHostHeader: false }, (req, res) => {
    refusePlainRequest(req, res, logger);
  });

  server.on('connect', (req, socket, head) => {
    // serveTunnel handles the tunnel's own failures, so this only catches a bug in it.
    serveTunnel(req, socket, head, secureContext, logger).catch((err: unknown) => {
      socket.destroy();
      logger.error({ err }, 'tunnel handler failed');
    });
  });

  return server;
}
