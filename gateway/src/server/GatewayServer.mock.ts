// The real GatewayServer with a mock upstream, on a free local port.
import { GatewayServer } from "./GatewayServer.ts";
import { MockLlamaUpstream } from "./LlamaUpstream.mock.ts";

export const CLIENT_TOKEN = "client-token";
export const MAX_BODY_BYTES = 1024;

export class GatewayServerUnderTest {
  readonly upstream = new MockLlamaUpstream();
  url = "";
  private readonly server: GatewayServer;

  constructor(fold: boolean) {
    this.server = new GatewayServer({
      clientToken: CLIENT_TOKEN,
      fold,
      maxBodyBytes: MAX_BODY_BYTES,
      upstream: this.upstream,
    });
  }

  async start(): Promise<this> {
    const { port } = await this.server.listen(0, "127.0.0.1");
    this.url = `http://127.0.0.1:${port}`;
    return this;
  }

  async stop(): Promise<void> {
    await this.server.close();
  }
}
