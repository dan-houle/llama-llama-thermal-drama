import { createServer, type Server } from 'node:http';
import type { Socket } from 'node:net';
import { createSecureContext } from 'node:tls';
import type { Logger } from 'ltd-logger/types/Logger';
import type { Allowlist } from '../policy/types/Allowlist.ts';
import { serveConnect } from '../tunnel/serveConnect.ts';
import type { Timeouts } from '../tunnel/types/Timeouts.ts';
import { refuseRequestOutsideTunnel } from './refuseRequestOutsideTunnel.ts';

export function buildProxyServer({
  logger,
  leafCert,
  leafKey,
  maxConnections,
  timeouts,
  allowlist,
}: {
  logger: Logger;
  leafCert: string;
  leafKey: string;
  maxConnections: number;
  timeouts: Timeouts;
  allowlist: Allowlist;
}): Server {
  // One for every tunnel, since the leaf names every allowed host.
  const secureContext = createSecureContext({ cert: leafCert, key: leafKey });

  // Off, so a request without a Host header still gets the refusal and its log line.
  const server = createServer({ requireHostHeader: false }, (req, res) => {
    refuseRequestOutsideTunnel({ req, res, logger });
  });

  // Node resets each connection past this as it arrives. A tunnel counts until it closes.
  server.maxConnections = maxConnections;
  server.on('drop', () => {
    logger.warn({ maxConnections }, 'connection dropped');
  });

  server.on('connect', (req, socket, head) => {
    // Node types the socket as any stream, since a server can be handed one, but a listening
    // server's sockets are net.Sockets.
    const clientSocket = socket as Socket;

    // serveConnect handles the tunnel's own failures, so this only catches a bug in it. The line
    // stands in for the tunnel's record.
    serveConnect({
      req,
      clientSocket,
      head,
      secureContext,
      timeouts,
      allowlist,
      logger,
    }).catch((err: unknown) => {
      socket.destroy();
      logger.error({ connect: req.url, err }, 'tunnel handler failed');
    });
  });

  return server;
}
