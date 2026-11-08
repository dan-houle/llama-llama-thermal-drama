// The only way a request leaves the proxy: a new HTTPS request to the
// tunnel's host, rebuilt from the client's method, path, headers and body,
// over a connection to a checked address.
import type { ClientRequest, IncomingMessage } from "node:http";
import { Agent, request as httpsRequest } from "node:https";
import { IDLE_TIMEOUT_MS } from "../limits.ts";
import { PublicAddressLookup } from "./PublicAddressLookup.ts";
import { requestHeaders } from "./forwardedHeaders.ts";
import type { ForwarderOptions } from "./types/ForwarderOptions.ts";

export class Forwarder {
  private readonly agent = new Agent({ keepAlive: true });
  private readonly checkedLookup: PublicAddressLookup;
  private readonly ca: string | undefined;
  private readonly port: number;

  constructor(options: ForwarderOptions = {}) {
    this.checkedLookup = new PublicAddressLookup(
      options.resolve,
      options.addressAllowed,
    );
    this.ca = options.ca;
    this.port = options.port ?? 443;
  }

  // The caller pipes the body in and handles the response. Certificate
  // checks are Node's defaults.
  send(host: string, req: IncomingMessage): ClientRequest {
    return httpsRequest({
      host,
      port: this.port,
      servername: host,
      method: req.method,
      path: req.url,
      headers: requestHeaders(req.headers, host),
      agent: this.agent,
      lookup: this.checkedLookup.lookup,
      ca: this.ca,
      timeout: IDLE_TIMEOUT_MS,
    });
  }

  close(): void {
    this.agent.destroy();
  }
}
