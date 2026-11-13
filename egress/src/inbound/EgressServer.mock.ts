// The real EgressServer, wired to mocks on a free local port. Names resolve
// to the mock sites and only 127.0.0.1 counts as public, unless a test passes
// other options.
import { once } from 'node:events';
import { connect as netConnect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { issueCertificates } from '../certs/issueCertificates.ts';
import type { Certificates } from '../certs/types/Certificates.ts';
import { MockRequestLog } from '../log/RequestLog.mock.ts';
import { MockAllowlist } from '../policy/Allowlist.mock.ts';
import { isLoopback } from '../policy/isPublicAddress.mock.ts';
import { Forwarder } from '../outbound/Forwarder.ts';
import { resolvesToLoopback } from '../outbound/resolveIPv4.mock.ts';
import { EgressServer } from './EgressServer.ts';
import { MockSandboxClient, NO_REPLY } from './SandboxClient.mock.ts';
import type { EgressServerUnderTestOptions } from './types/EgressServerUnderTestOptions.mock.ts';
import type { Reply } from './types/Reply.mock.ts';
import type { SendOptions } from './types/SendOptions.mock.ts';

export class EgressServerUnderTest {
  readonly log = new MockRequestLog();
  readonly certificates: Certificates;
  port = 0;
  private readonly forwarder: Forwarder;
  private readonly server: EgressServer;

  constructor(options: EgressServerUnderTestOptions = {}) {
    const allowlist = options.allowlist ?? new MockAllowlist();
    this.certificates = issueCertificates(allowlist.hosts);
    this.forwarder = new Forwarder({
      resolve: resolvesToLoopback,
      addressAllowed: isLoopback,
      ...options.forwarder,
    });
    this.server = new EgressServer({
      allowlist,
      leafCert: this.certificates.leafCert,
      leafKey: this.certificates.leafKey,
      log: options.log ?? this.log,
      forwarder: this.forwarder,
    });
  }

  async start(): Promise<this> {
    this.port = (await this.server.listen(0, '127.0.0.1')).port;
    return this;
  }

  async stop(): Promise<void> {
    await this.server.close();
    this.forwarder.close();
  }

  // Opens a tunnel and starts TLS without checking names, as hostile code
  // wouldn't either.
  async tunnel(
    target: string,
    sni: string | null,
    alpn?: string[],
  ): Promise<{ status: number | null; client: MockSandboxClient }> {
    const raw = netConnect(this.port, '127.0.0.1');
    const plain = new MockSandboxClient(raw);
    plain.send(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
    const { status } = await plain.reply({ headOnly: true });
    if (status !== 200) return { status, client: plain };
    plain.stopReading();
    const socket = tlsConnect({
      socket: raw,
      servername: sni ?? '',
      ca: this.certificates.caCert,
      checkServerIdentity: EgressServerUnderTest.acceptAnyName,
      ALPNProtocols: alpn,
    });
    await once(socket, 'secureConnect');
    return { status, client: new MockSandboxClient(socket) };
  }

  // Sends one request through a new tunnel. The SNI is the host unless
  // options.sni is set.
  async send(request: string, options: SendOptions = {}): Promise<Reply> {
    const host = options.host ?? 'registry.npmjs.org';
    const sni = options.sni === undefined ? host : options.sni;
    const { status, client } = await this.tunnel(`${host}:443`, sni);
    try {
      if (status !== 200) return { ...NO_REPLY, status };
      client.send(request);
      return await client.reply({
        headOnly: options.headOnly,
        timeoutMs: options.timeoutMs,
      });
    } finally {
      client.close();
    }
  }

  private static acceptAnyName(): undefined {
    return undefined;
  }
}
