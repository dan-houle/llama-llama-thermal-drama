import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Agent } from 'node:https';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { finished } from 'node:stream/promises';
import { TLSSocket } from 'node:tls';
import type { Logger } from 'ltd-logger/types/Logger';
import type { Allowlist } from '../policy/types/Allowlist.ts';
import { refuseConnectInTunnel } from '../request/refuseConnectInTunnel.ts';
import { refuseOverlappingRequest } from '../request/refuseOverlappingRequest.ts';
import { serveRequest } from '../request/serveRequest.ts';
import { ClientWaitTimer } from './ClientWaitTimer.ts';
import type { Timeouts } from './types/Timeouts.ts';
import type { TunnelEnding } from './types/TunnelEnding.ts';
import type { TunnelOptions } from './types/TunnelOptions.ts';

// Owns the decrypted connection and its site connections for one CONNECT.
export class Tunnel {
  private readonly clientSocket: Socket;
  private readonly connectHost: string;
  private readonly siteIpAddress: string;
  private readonly timeouts: Timeouts;
  private readonly allowlist: Allowlist;
  private readonly logger: Logger;
  private readonly tlsSocket: TLSSocket;
  private readonly clientWaitTimer: ClientWaitTimer;
  private readonly siteAgent: Agent;
  private readonly tunnelServer: Server;
  private tunnelError: Error | undefined;
  private requestCount = 0;
  private requestInProgress = false;

  constructor({
    clientSocket,
    head,
    connectHost,
    siteIpAddress,
    secureContext,
    timeouts,
    allowlist,
    logger,
  }: TunnelOptions) {
    this.clientSocket = clientSocket;
    this.connectHost = connectHost;
    this.siteIpAddress = siteIpAddress;
    this.timeouts = timeouts;
    this.allowlist = allowlist;
    this.logger = logger;

    // Bytes sent right behind the CONNECT must reach the TLS socket first.
    if (head.length > 0) {
      clientSocket.unshift(head);
    }

    // HTTP/1.1 only, the one protocol Node's HTTP server reads.
    this.tlsSocket = new TLSSocket(clientSocket, {
      isServer: true,
      secureContext,
      ALPNProtocols: ['http/1.1'],
    });

    this.clientWaitTimer = new ClientWaitTimer({
      handshakeTimeoutMs: timeouts.handshakeTimeoutMs,
      requestHeadTimeoutMs: timeouts.requestHeadTimeoutMs,
      onTimeout: (error) => this.destroy(error),
    });

    // A site that reads one request as two can affect only this tunnel.
    this.siteAgent = new Agent({ keepAlive: true });

    // Never listens: parses decrypted bytes from the socket handed to it.
    // A missing Host must still reach the request's refusal and log line.
    // ClientWaitTimer limits the wait between requests, including partial heads.
    this.tunnelServer = createServer({ requireHostHeader: false, keepAliveTimeout: 0 });
  }

  // Called once by serveConnect, immediately after construction.
  async run(): Promise<TunnelEnding> {
    this.attachListeners();

    const tunnelClosed = new Promise<void>((resolve) => {
      this.tlsSocket.once('close', () => resolve());
    });

    try {
      this.clientWaitTimer.handshakeStarted();
      this.tunnelServer.emit('connection', this.tlsSocket);
      await tunnelClosed;
    } finally {
      this.clientWaitTimer.stop();
      this.siteAgent.destroy();
    }

    return {
      result: this.tunnelError === undefined ? 'closed' : 'failed',
      status: 200,
      reason: undefined,
      error: this.tunnelError?.message,
      requestCount: this.requestCount,
    };
  }

  private attachListeners(): void {
    this.tlsSocket.on('error', (error: Error) => {
      this.recordError(error);
    });

    // Node marks the end of a server's handshake with 'secure'.
    this.tlsSocket.once('secure', () => {
      this.clientWaitTimer.handshakeEnded();
    });

    // TLS traffic counts as activity on the client's socket too.
    this.clientSocket.setTimeout(this.timeouts.tunnelIdleTimeoutMs);
    this.clientSocket.on('timeout', () => {
      this.destroy(new Error(`tunnel idle for ${this.timeouts.tunnelIdleTimeoutMs / 1000} s`));
    });

    this.tunnelServer.on('request', (req, res) => {
      this.onRequest(req, res);
    });

    // Without a listener, Node closes the tunnel without an answer or log.
    this.tunnelServer.on('connect', (req, socket) => {
      this.onConnect(req, socket);
    });
  }

  private destroy(error: Error): void {
    this.clientWaitTimer.stop();
    this.tlsSocket.destroy(error);
  }

  private recordError(error: Error): void {
    // The first error is the cause; any later one is fallout from it.
    if (this.tunnelError === undefined) {
      this.tunnelError = error;
    }
  }

  private onRequest(req: IncomingMessage, res: ServerResponse): void {
    // Node still emits the requests left in a chunk after the socket is destroyed.
    if (this.tlsSocket.destroyed) {
      return;
    }

    this.requestCount += 1;
    if (this.requestInProgress) {
      this.refuseOverlap(req);
      return;
    }

    this.requestInProgress = true;
    this.clientWaitTimer.requestStarted();

    // Hold admission through both bodies, or release once on either failure.
    Promise.all([finished(req, { cleanup: true }), finished(res, { cleanup: true })]).then(
      () => this.onRequestEnded(),
      () => this.onRequestEnded(),
    );

    // serveRequest handles request failures; this catches only a bug in it.
    // The line stands in for the request's record.
    serveRequest({
      req,
      res,
      connectHost: this.connectHost,
      siteIpAddress: this.siteIpAddress,
      sni: this.sni(),
      siteAgent: this.siteAgent,
      siteIdleTimeoutMs: this.timeouts.siteIdleTimeoutMs,
      allowlist: this.allowlist,
      logger: this.logger,
    }).catch((err: unknown) => {
      res.destroy();
      this.logger.error(
        { method: req.method, host: this.connectHost, path: req.url, err },
        'request handler failed',
      );
    });
  }

  private onRequestEnded(): void {
    this.requestInProgress = false;
    this.clientWaitTimer.requestEnded();
  }

  private onConnect(req: IncomingMessage, socket: Duplex): void {
    // Node still emits a CONNECT left in a chunk after the socket is destroyed.
    if (this.tlsSocket.destroyed) {
      return;
    }

    this.requestCount += 1;
    if (this.requestInProgress) {
      this.refuseOverlap(req);
      return;
    }

    this.clientWaitTimer.stop();
    refuseConnectInTunnel({
      req,
      socket,
      connectHost: this.connectHost,
      siteIpAddress: this.siteIpAddress,
      sni: this.sni(),
      logger: this.logger,
    });
  }

  private refuseOverlap(req: IncomingMessage): void {
    refuseOverlappingRequest({
      req,
      closeTunnel: (error) => this.destroy(error),
      connectHost: this.connectHost,
      siteIpAddress: this.siteIpAddress,
      sni: this.sni(),
      logger: this.logger,
    });
  }

  private sni(): string | undefined {
    // The handshake has set the SNI by now, or false if the client sent none.
    return typeof this.tlsSocket.servername === 'string' ? this.tlsSocket.servername : undefined;
  }
}
