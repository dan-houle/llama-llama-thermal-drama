// One CONNECT tunnel: the client's TLS session over the raw socket, served
// with the proxy's leaf and HTTP/1.1 only. It closes itself when idle or on
// error.
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";
import { TLSSocket, type SecureContext } from "node:tls";
import { IDLE_TIMEOUT_MS } from "../limits.ts";

export class Tunnel {
  readonly target: string; // as the CONNECT request line sent it
  readonly host: string;
  readonly tls: TLSSocket;
  private readonly raw: Duplex;
  private readonly openTunnels: Set<Tunnel>;
  private secured = false;

  constructor(
    target: string,
    host: string,
    raw: Duplex,
    secureContext: SecureContext,
    openTunnels: Set<Tunnel>,
  ) {
    this.target = target;
    this.host = host;
    this.raw = raw;
    this.openTunnels = openTunnels;
    (raw as Socket).setTimeout(IDLE_TIMEOUT_MS);
    raw.on("timeout", this.destroy);
    raw.on("error", this.destroy);
    raw.on("close", this.onClose);
    this.tls = new TLSSocket(raw, {
      isServer: true,
      secureContext,
      ALPNProtocols: ["http/1.1"],
    });
    this.tls.on("secure", this.onSecure);
    this.tls.on("error", this.onTlsError);
    openTunnels.add(this);
  }

  // The name the client sent in its TLS handshake, or null for none.
  get sni(): string | null {
    return typeof this.tls.servername === "string" ? this.tls.servername : null;
  }

  readonly destroy = (): void => {
    this.raw.destroy();
  };

  private readonly onClose = (): void => {
    this.openTunnels.delete(this);
  };

  private readonly onSecure = (): void => {
    this.secured = true;
  };

  private readonly onTlsError = (error: Error): void => {
    if (!this.secured) {
      console.error(
        `ltd-egress: TLS with a client failed (${this.host}): ${error.message}`,
      );
    }
    this.tls.destroy();
  };
}
