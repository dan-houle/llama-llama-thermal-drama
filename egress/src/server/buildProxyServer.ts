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

  // Off, so a request without a Host header still gets the refusal and its log line.
  const server = createServer({ requireHostHeader: false }, (req, res) => {
    refusePlainRequest(req, res, logger);
  });

  server.on('connect', (req, socket, head) => {
    // serveTunnel handles the tunnel's own failures, so this only catches a bug in it. The line
    // stands in for the tunnel's record.
    serveTunnel(req, socket, head, secureContext, logger).catch((err: unknown) => {
      socket.destroy();
      logger.error({ err, connect: req.url }, 'tunnel handler failed');
    });
  });

  return server;
}
