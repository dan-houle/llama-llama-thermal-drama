// The proxy's listener. Outside a tunnel it allows only CONNECT to an
// allowlisted host; inside one it terminates TLS, checks each request, and
// hands it to a ForwardedRequest or a RefusedRequest.
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { createSecureContext, type SecureContext } from "node:tls";
import {
  connectArrival,
  denial,
  requestArrival,
  unparsedArrival,
} from "../log/logRecord.ts";
import type { Arrival } from "../log/types/Arrival.ts";
import type { LogSink } from "../log/types/LogSink.ts";
import type { Forwarder } from "../outbound/Forwarder.ts";
import type { Allowlist } from "../policy/Allowlist.ts";
import { bodyRefusal } from "../policy/bodyRefusal.ts";
import type { Framing } from "../policy/types/Framing.ts";
import { ForwardedRequest } from "./ForwardedRequest.ts";
import { RefusedRequest } from "./RefusedRequest.ts";
import { Tunnel } from "./Tunnel.ts";
import type { EgressServerOptions } from "./types/EgressServerOptions.ts";

// For bytes Node's HTTP parser couldn't read as a request.
const BAD_REQUEST = "HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n";

export class EgressServer {
  private readonly allowlist: Allowlist;
  private readonly log: LogSink;
  private readonly forwarder: Forwarder;
  private readonly secureContext: SecureContext;
  // The client's plain HTTP, where only CONNECT is allowed.
  private readonly plainServer: Server;
  // The requests inside decrypted tunnels. It never listens: onConnect hands
  // it each tunnel's TLS socket.
  private readonly tunnelServer: Server;
  // Each tunnel by its TLS socket, the only place a request's destination
  // comes from.
  private readonly tunnels = new WeakMap<Duplex, Tunnel>();
  // The HTTP server stops tracking a socket at CONNECT, so close() uses this.
  private readonly openTunnels = new Set<Tunnel>();
  // Sockets answered without their body being read, and now closing.
  private readonly closing = new WeakSet<Duplex>();

  constructor(options: EgressServerOptions) {
    this.allowlist = options.allowlist;
    this.log = options.log;
    this.forwarder = options.forwarder;
    this.secureContext = createSecureContext({
      cert: options.leafCert,
      key: options.leafKey,
    });

    // Off, so a missing Host reaches the checks and the log, not Node's 400.
    this.plainServer = createServer(
      { requireHostHeader: false },
      this.onPlainRequest,
    );
    this.plainServer.on("connect", this.onConnect);
    this.plainServer.on("upgrade", this.onPlainUpgrade);
    this.plainServer.on("clientError", this.onClientError);

    this.tunnelServer = createServer(
      { requireHostHeader: false },
      this.onTunnelRequest,
    );
    this.tunnelServer.on("connect", this.onTunnelConnect);
    this.tunnelServer.on("upgrade", this.onTunnelUpgrade);
    this.tunnelServer.on("clientError", this.onClientError);
  }

  async listen(port: number, host: string): Promise<AddressInfo> {
    this.plainServer.listen(port, host);
    await once(this.plainServer, "listening");
    return this.plainServer.address() as AddressInfo;
  }

  async close(): Promise<void> {
    for (const tunnel of this.openTunnels) tunnel.destroy();
    this.plainServer.closeAllConnections();
    this.plainServer.close();
    await once(this.plainServer, "close");
  }

  private readonly onPlainRequest = (
    req: IncomingMessage,
    res: ServerResponse,
  ): void => {
    this.answerRequest(req, res, null);
  };

  private readonly onTunnelRequest = (
    req: IncomingMessage,
    res: ServerResponse,
  ): void => {
    this.answerRequest(req, res, this.tunnels.get(req.socket) ?? null);
  };

  private readonly onConnect = (
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ): void => {
    const target = req.url ?? "";
    const colon = target.lastIndexOf(":");
    const host = colon < 0 ? target : target.slice(0, colon);
    const port = colon < 0 ? "" : target.slice(colon + 1);
    const refusal = this.connectRefusal(host, port);
    if (refusal !== null) {
      this.refuseSocket(socket, connectArrival(req), refusal);
      return;
    }
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head.length > 0) socket.unshift(head);
    const tunnel = new Tunnel(
      target,
      host,
      socket,
      this.secureContext,
      this.openTunnels,
    );
    this.tunnels.set(tunnel.tls, tunnel);
    this.tunnelServer.emit("connection", tunnel.tls);
  };

  private readonly onPlainUpgrade = (
    req: IncomingMessage,
    socket: Duplex,
  ): void => {
    this.refuseSocket(socket, this.arrivalOf(req), "not in a TLS tunnel");
  };

  private readonly onTunnelConnect = (
    req: IncomingMessage,
    socket: Duplex,
  ): void => {
    this.refuseSocket(
      socket,
      this.arrivalOf(req),
      "request line must be a plain path",
    );
  };

  private readonly onTunnelUpgrade = (
    req: IncomingMessage,
    socket: Duplex,
  ): void => {
    this.refuseSocket(socket, this.arrivalOf(req), "upgrades not allowed");
  };

  // Bytes Node's parser rejected, so nothing was sent. Other client errors,
  // such as a reset, just close the socket.
  private readonly onClientError = (
    error: Error & { code?: string },
    socket: Duplex,
  ): void => {
    // The parser reached a body refused unread, which is logged already.
    if (this.closing.has(socket)) {
      socket.destroy();
      return;
    }
    if (error.code?.startsWith("HPE_")) {
      const tunnel = this.tunnels.get(socket);
      const arrival = unparsedArrival(
        tunnel?.target ?? null,
        tunnel?.sni ?? null,
      );
      this.log.write({
        ...arrival,
        ...denial("malformed request", 400, null),
        error: error.code,
      });
      if (socket.writable) {
        socket.end(BAD_REQUEST);
        return;
      }
    }
    socket.destroy();
  };

  // Every request goes through here. A body that can't be read safely is
  // refused unread and its connection closed. Only an allowed request in a
  // tunnel is forwarded.
  private answerRequest(
    req: IncomingMessage,
    res: ServerResponse,
    tunnel: Tunnel | null,
  ): void {
    const arrival = this.arrivalOf(req);
    const unreadable = bodyRefusal(EgressServer.framingOf(req));
    if (unreadable !== null) {
      this.closing.add(req.socket);
      new RefusedRequest(req, res, arrival, unreadable, this.log).answerNow();
      return;
    }
    if (tunnel === null) {
      new RefusedRequest(
        req,
        res,
        arrival,
        "not in a TLS tunnel",
        this.log,
      ).answerAfterBody();
      return;
    }
    const refusal = this.requestRefusal(req, tunnel);
    if (refusal !== null) {
      new RefusedRequest(
        req,
        res,
        arrival,
        refusal,
        this.log,
      ).answerAfterBody();
      return;
    }
    new ForwardedRequest(req, res, arrival, this.log).send(
      this.forwarder,
      tunnel.host,
    );
  }

  // A check that throws refuses, rather than letting the CONNECT through.
  private connectRefusal(host: string, port: string): string | null {
    try {
      return this.allowlist.connectRefusal(host, port);
    } catch (error) {
      return EgressServer.failedCheck("the CONNECT check", error);
    }
  }

  // A check that throws refuses, rather than letting the request through.
  private requestRefusal(req: IncomingMessage, tunnel: Tunnel): string | null {
    try {
      return this.allowlist.requestRefusal({
        tunnel: tunnel.host,
        sni: tunnel.sni,
        method: req.method ?? "",
        target: req.url ?? "",
        hostHeaders: req.headersDistinct["host"] ?? [],
        upgrade: "upgrade" in req.headers,
      });
    } catch (error) {
      return EgressServer.failedCheck("the request check", error);
    }
  }

  private arrivalOf(req: IncomingMessage): Arrival {
    const tunnel = this.tunnels.get(req.socket);
    return requestArrival(req, tunnel?.target ?? null, tunnel?.sni ?? null);
  }

  // A 403 written straight to the socket, for traffic that never became an
  // ordinary request.
  private refuseSocket(socket: Duplex, arrival: Arrival, reason: string): void {
    socket.on("error", EgressServer.ignoreError);
    this.log.write({ ...arrival, ...denial(reason, 403, null) });
    const body = `ltd-egress: ${reason}\n`;
    socket.end(
      "HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\n" +
        `content-length: ${Buffer.byteLength(body)}\r\nconnection: close\r\n\r\n${body}`,
    );
  }

  private static framingOf(req: IncomingMessage): Framing {
    return {
      httpVersion: req.httpVersion,
      contentLengths: req.headersDistinct["content-length"] ?? [],
      transferEncodings: req.headersDistinct["transfer-encoding"] ?? [],
    };
  }

  private static failedCheck(what: string, error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`ltd-egress: ${what} failed: ${message}`);
    return `${what} failed`;
  }

  // Only keeps the error from crashing the process: Node destroys an errored
  // socket, and Tunnel its TLS socket.
  private static ignoreError(): void {}
}
