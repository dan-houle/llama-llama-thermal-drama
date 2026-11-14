import { createServer, type Server } from 'node:http';
import type { Logger } from 'pino';
import { relayTunnel } from '../tunnel/relayTunnel.ts';
import { refusePlainRequest } from './refusePlainRequest.ts';

// The proxy's listener, built without listening. A CONNECT opens a tunnel; any other request is
// refused.
export function buildProxyServer(options: { logger: Logger }): Server {
  const { logger } = options;

  // Off, so a request without a Host header reaches the refusal and its log line, not Node's 400.
  const server = createServer({ requireHostHeader: false }, (req, res) => {
    refusePlainRequest(req, res, logger);
  });

  server.on('connect', (req, socket, head) => {
    // relayTunnel handles the tunnel's own failures, so this only catches a bug in it.
    relayTunnel(req, socket, head, logger).catch((err: unknown) => {
      socket.destroy();
      logger.error({ err }, 'tunnel handler failed');
    });
  });

  return server;
}
