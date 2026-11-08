// The whole proxy against mock HTTPS sites on 127.0.0.1, with no network.
// Names resolve to the mocks and only 127.0.0.1 counts as public;
// isPublicAddress.test.ts covers the real address check.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { connect as netConnect } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { setImmediate as nextTurn } from "node:timers/promises";
import { issueCertificates } from "../certs/issueCertificates.ts";
import type { Certificates } from "../certs/types/Certificates.ts";
import { MAX_REQUEST_BODY } from "../limits.ts";
import type { LogRecord } from "../log/types/LogRecord.ts";
import { RequestLog } from "../log/RequestLog.ts";
import { MockAllowlist } from "../policy/Allowlist.mock.ts";
import { MockSites } from "../outbound/Sites.mock.ts";
import type { ForwarderOptions } from "../outbound/types/ForwarderOptions.ts";
import {
  resolvesToLoopbackAndPrivate,
  resolvesToNothing,
  resolvesToPrivate,
  throwingResolver,
} from "../outbound/resolveIPv4.mock.ts";
import { EgressServerUnderTest } from "./EgressServer.mock.ts";
import type { SendOptions } from "./types/SendOptions.mock.ts";
import { MockSandboxClient } from "./SandboxClient.mock.ts";

const allowlist = new MockAllowlist();

let siteCertificates: Certificates;
let sites: MockSites;
let sitesPort: number;
let server: EgressServerUnderTest;

function forwarderOptions(): ForwarderOptions {
  return { ca: siteCertificates.caCert, port: sitesPort };
}

before(async () => {
  siteCertificates = issueCertificates(allowlist.hosts);
  sites = new MockSites(siteCertificates);
  sitesPort = await sites.start();
  server = await new EgressServerUnderTest({
    forwarder: forwarderOptions(),
  }).start();
});

after(async () => {
  await server.stop();
  sites.stop();
});

// Checks that a request is refused, reaches no site, and is logged with the
// reason.
async function assertRefused(
  reason: string,
  request: string,
  path: string,
  options: SendOptions = {},
): Promise<LogRecord> {
  const mark = sites.mark();
  const reply = await server.send(request, options);
  assert.equal(reply.status, 403, path);
  assert.ok(reply.body.toString().includes(reason), reply.body.toString());
  assert.deepEqual(
    await sites.seenSince(mark),
    { handshakes: 0, requests: 0 },
    path,
  );
  const record = await server.log.recordFor(path);
  assert.equal(record.decision, "deny");
  assert.equal(record.reason, reason);
  assert.equal(record.status, 403);
  assert.equal(record.address, null);
  return record;
}

describe("tunnels", () => {
  test("open to an allowed host", async () => {
    const { status, client } = await server.tunnel(
      "registry.npmjs.org:443",
      "registry.npmjs.org",
    );
    client.close();
    assert.equal(status, 200);
  });

  test("are refused to other hosts, ports and spellings, before any lookup", async () => {
    for (const target of [
      "example.com:443",
      "registry.npmjs.org:80",
      "registry.npmjs.org:8443",
      "registry.npmjs.org",
      "REGISTRY.NPMJS.ORG:443",
      "registry.npmjs.org.:443",
      "104.16.0.34:443",
      "127.0.0.1:443",
      "[::1]:443",
      "codeload.github.com:443",
    ]) {
      const mark = sites.mark();
      const { status, client } = await server.tunnel(target, null);
      client.close();
      assert.equal(status, 403, target);
      assert.equal((await sites.seenSince(mark)).handshakes, 0, target);
    }
    let sawExample = false;
    for (const record of server.log.records) {
      if (record.method !== "CONNECT") continue;
      assert.equal(record.decision, "deny");
      if (
        record.connect === "example.com:443" &&
        record.reason === "host not allowed"
      ) {
        sawExample = true;
      }
    }
    assert.ok(sawExample);
  });

  test("serve a leaf that covers only the allowlist", async () => {
    for (const [name, expected] of [
      ["api.github.com", "ok"],
      ["discord.com", "ERR_TLS_CERT_ALTNAME_INVALID"],
    ]) {
      const raw = netConnect(server.port, "127.0.0.1");
      const plain = new MockSandboxClient(raw);
      plain.send("CONNECT api.github.com:443 HTTP/1.1\r\nHost: x\r\n\r\n");
      await plain.reply({ headOnly: true });
      plain.stopReading();
      const socket = tlsConnect({
        socket: raw,
        servername: name,
        ca: server.certificates.caCert,
      });
      let outcome = "ok";
      try {
        await once(socket, "secureConnect");
      } catch (error) {
        outcome = (error as NodeJS.ErrnoException).code ?? "error";
      }
      socket.destroy();
      assert.equal(outcome, expected, name);
    }
  });

  test("offer only HTTP/1.1", async () => {
    const { client } = await server.tunnel(
      "registry.npmjs.org:443",
      "registry.npmjs.org",
      ["h2", "http/1.1"],
    );
    assert.equal((client.socket as TLSSocket).alpnProtocol, "http/1.1");
    client.close();
  });
});

describe("allowed requests", () => {
  test("reach the site with matching names, and are logged", async () => {
    const mark = sites.mark();
    const reply = await server.send(
      MockSandboxClient.request("GET", "/allowed"),
    );
    assert.equal(reply.status, 200);
    assert.equal(reply.body.toString(), "site registry.npmjs.org /allowed");
    assert.equal((await sites.seenSince(mark)).requests, 1);
    assert.equal(sites.handshakes.at(-1), "registry.npmjs.org");
    const record = await server.log.recordFor("/allowed");
    assert.equal(record.decision, "allow");
    assert.equal(record.reason, null);
    assert.equal(record.connect, "registry.npmjs.org:443");
    assert.equal(record.sni, "registry.npmjs.org");
    assert.equal(record.host, "registry.npmjs.org");
    assert.equal(record.status, 200);
    assert.equal(record.bytes, "site registry.npmjs.org /allowed".length);
    assert.equal(record.address, "127.0.0.1");
  });

  test("never forward credentials or log them", async () => {
    const secrets: [string, string][] = [
      ["Authorization", "Bearer secret-token-1"],
      ["Cookie", "session=secret-cookie-2"],
      ["Proxy-Authorization", "Basic secret-proxy-3"],
    ];
    const reply = await server.send(
      MockSandboxClient.request("GET", "/credentials", { headers: secrets }),
    );
    assert.equal(reply.status, 200);
    const [sent] = sites.requestsTo("/credentials");
    assert.ok(sent);
    for (const name of ["authorization", "cookie", "proxy-authorization"]) {
      assert.ok(!sent.headers.includes(name), name);
    }
    const record = await server.log.recordFor("/credentials");
    assert.deepEqual(record.headers[1], ["Authorization", "<redacted>"]);
    const logged = JSON.stringify(server.log.records);
    for (const secret of [
      "secret-token-1",
      "secret-cookie-2",
      "secret-proxy-3",
    ]) {
      assert.ok(!logged.includes(secret), secret);
    }
  });

  test("include git reads on github.com", async () => {
    const advert = "/octocat/Hello-World/info/refs?service=git-upload-pack";
    const reply = await server.send(
      MockSandboxClient.request("GET", advert, { host: "github.com" }),
      {
        host: "github.com",
      },
    );
    assert.equal(reply.status, 200);
    const pack = "/octocat/Hello-World.git/git-upload-pack";
    const body =
      "0032want 7fd1a60b01f91b314f59955a4e4d4e80d8edf11d\n00000009done\n";
    const packReply = await server.send(
      MockSandboxClient.request("POST", pack, { host: "github.com", body }),
      {
        host: "github.com",
      },
    );
    assert.equal(packReply.status, 200);
    assert.equal(sites.requestsTo(pack)[0]?.body.toString(), body);
    assert.equal((await server.log.recordFor(pack)).body?.text, body);
  });

  test("include HEAD", async () => {
    const reply = await server.send(
      MockSandboxClient.request("HEAD", "/head"),
      { headOnly: true },
    );
    assert.equal(reply.status, 200);
  });

  test("stream a large response and count it", async () => {
    const reply = await server.send(MockSandboxClient.request("GET", "/big"), {
      timeoutMs: 20000,
    });
    assert.equal(reply.status, 200);
    assert.equal(reply.body.length, MockSites.BIG_RESPONSE);
    assert.equal(
      (await server.log.recordFor("/big")).bytes,
      MockSites.BIG_RESPONSE,
    );
  });
});

describe("refused requests", () => {
  test("an SNI swap", async () => {
    await assertRefused(
      "SNI doesn't match the tunnel",
      MockSandboxClient.request("GET", "/sni-swap", { host: "discord.com" }),
      "/sni-swap",
      { sni: "discord.com" },
    );
  });

  test("no SNI", async () => {
    await assertRefused(
      "SNI doesn't match the tunnel",
      MockSandboxClient.request("GET", "/no-sni"),
      "/no-sni",
      {
        sni: null,
      },
    );
  });

  test("a Host swap", async () => {
    await assertRefused(
      "Host doesn't match the tunnel",
      MockSandboxClient.request("GET", "/host-swap", { host: "discord.com" }),
      "/host-swap",
    );
  });

  test("a Host with another port", async () => {
    await assertRefused(
      "Host doesn't match the tunnel",
      MockSandboxClient.request("GET", "/host-port", {
        host: "registry.npmjs.org:8443",
      }),
      "/host-port",
    );
  });

  test("two Host headers", async () => {
    await assertRefused(
      "needs exactly one Host header",
      MockSandboxClient.request("GET", "/two-hosts", {
        headers: [["Host", "discord.com"]],
      }),
      "/two-hosts",
    );
  });

  test("no Host header", async () => {
    await assertRefused(
      "needs exactly one Host header",
      "GET /no-host HTTP/1.1\r\n\r\n",
      "/no-host",
    );
  });

  test("an absolute-form request line naming another site", async () => {
    await assertRefused(
      "request line must be a plain path",
      "GET https://discord.com/absolute HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n",
      "https://discord.com/absolute",
    );
  });

  test("a WebSocket upgrade", async () => {
    await assertRefused(
      "upgrades not allowed",
      MockSandboxClient.request("GET", "/upgrade", {
        headers: [
          ["Connection", "Upgrade"],
          ["Upgrade", "websocket"],
          ["Sec-WebSocket-Version", "13"],
          ["Sec-WebSocket-Key", "dGhlIHNhbXBsZSBub25jZQ=="],
        ],
      }),
      "/upgrade",
    );
  });

  test("an Upgrade header without Connection: upgrade", async () => {
    await assertRefused(
      "upgrades not allowed",
      MockSandboxClient.request("GET", "/upgrade-only", {
        headers: [["Upgrade", "websocket"]],
      }),
      "/upgrade-only",
    );
  });

  test("npm publish, with its body logged", async () => {
    const body = JSON.stringify({
      name: "ltd-egress-test",
      readme: "project data",
    });
    const record = await assertRefused(
      "method or path not allowed",
      MockSandboxClient.request("PUT", "/ltd-egress-test", { body }),
      "/ltd-egress-test",
    );
    assert.equal(record.body?.text, body);
    assert.equal(
      record.body?.sha256,
      createHash("sha256").update(body).digest("hex"),
    );
  });

  test("a refused body is capped in the log", async () => {
    const body = "b".repeat(100 * 1024);
    const record = await assertRefused(
      "method or path not allowed",
      MockSandboxClient.request("PUT", "/big-put", { body }),
      "/big-put",
    );
    assert.equal(record.body?.size, body.length);
    assert.equal(record.body?.truncated, true);
    assert.equal(record.body?.text?.length, 64 * 1024);
  });

  test("GitHub writes and pages", async () => {
    for (const [method, path] of [
      ["GET", "/octocat/Hello-World/info/refs?service=git-receive-pack"],
      ["POST", "/octocat/Hello-World/git-receive-pack"],
      ["POST", "/session"],
      ["GET", "/octocat/Hello-World"],
      ["POST", "/octocat/../login/git-upload-pack"],
      ["POST", "/octocat%2f..%2flogin/x/git-upload-pack"],
    ] as const) {
      await assertRefused(
        "method or path not allowed",
        MockSandboxClient.request(method, path, {
          host: "github.com",
          body: method === "POST" ? "x" : "",
        }),
        path,
        { host: "github.com" },
      );
    }
  });

  test("GitHub API writes", async () => {
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
      const path = `/repos/octocat/Hello-World/${method.toLowerCase()}`;
      await assertRefused(
        "method or path not allowed",
        MockSandboxClient.request(method, path, {
          host: "api.github.com",
          body: "{}",
        }),
        path,
        { host: "api.github.com" },
      );
    }
  });

  test("plain HTTP, without a tunnel", async () => {
    const mark = sites.mark();
    const client = new MockSandboxClient(netConnect(server.port, "127.0.0.1"));
    client.send(
      "GET http://registry.npmjs.org/plain HTTP/1.1\r\nHost: registry.npmjs.org\r\n\r\n",
    );
    assert.equal((await client.reply()).status, 403);
    client.close();
    assert.equal((await sites.seenSince(mark)).requests, 0);
    const record = await server.log.recordFor(
      "http://registry.npmjs.org/plain",
    );
    assert.equal(record.reason, "not in a TLS tunnel");
  });

  test("a later request in the same tunnel", async () => {
    const { status, client } = await server.tunnel(
      "registry.npmjs.org:443",
      "registry.npmjs.org",
    );
    assert.equal(status, 200);
    client.send(MockSandboxClient.request("GET", "/first"));
    assert.equal((await client.reply()).status, 200);
    client.send(
      MockSandboxClient.request("GET", "/second", { host: "discord.com" }),
    );
    assert.equal((await client.reply()).status, 403);
    client.close();
    assert.equal(sites.requestsTo("/first").length, 1);
    assert.equal(sites.requestsTo("/second").length, 0);
    assert.equal(
      (await server.log.recordFor("/second")).reason,
      "Host doesn't match the tunnel",
    );
  });

  test("a declared body over the limit is never read", async () => {
    const path = "/octocat/Hello-World/git-upload-pack";
    const head =
      `POST ${path} HTTP/1.1\r\nHost: github.com\r\n` +
      `Content-Length: ${MAX_REQUEST_BODY + 1}\r\n\r\n`;
    const mark = sites.mark();
    const reply = await server.send(head, { host: "github.com" });
    assert.equal(reply.status, 403);
    assert.equal((await sites.seenSince(mark)).requests, 0);
    assert.equal(
      (await server.log.recordFor(path)).reason,
      "request body too large",
    );
  });

  test("a chunked body over the limit is cut off", async () => {
    const path = "/octocat/Chunked/git-upload-pack";
    const { client } = await server.tunnel("github.com:443", "github.com");
    client.send(
      `POST ${path} HTTP/1.1\r\nHost: github.com\r\nTransfer-Encoding: chunked\r\n\r\n`,
    );
    const chunk = Buffer.alloc(1024 * 1024, "c");
    for (
      let sent = 0;
      sent <= MAX_REQUEST_BODY && !client.closed;
      sent += chunk.length
    ) {
      client.send(`${chunk.length.toString(16)}\r\n`);
      client.send(chunk);
      client.send("\r\n");
      await nextTurn();
    }
    const reply = await client.reply({ timeoutMs: 5000 });
    client.close();
    assert.notEqual(reply.status, 200);
    assert.equal(
      (await server.log.recordFor(path)).error,
      "request body too large",
    );
  });
});

describe("malformed traffic", () => {
  test("is refused and never reaches a site", async () => {
    for (const [name, request, status, reason] of [
      [
        "nested CONNECT",
        "CONNECT discord.com:443 HTTP/1.1\r\nHost: discord.com:443\r\n\r\n",
        403,
        "request line must be a plain path",
      ],
      [
        "Content-Length with Transfer-Encoding",
        "GET /smuggle HTTP/1.1\r\nHost: registry.npmjs.org\r\nContent-Length: 4\r\n" +
          "Transfer-Encoding: chunked\r\n\r\n0\r\n\r\nGET /smuggled HTTP/1.1\r\n" +
          "Host: discord.com\r\n\r\n",
        400,
        "malformed request",
      ],
      [
        "HTTP/2 preface",
        "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n",
        400,
        "malformed request",
      ],
      [
        "folded header",
        "GET /fold HTTP/1.1\r\n\tHost: discord.com\r\nHost: registry.npmjs.org\r\n\r\n",
        400,
        "malformed request",
      ],
      ["not HTTP", "\x00\x01this is not http\n", 400, "malformed request"],
    ] as const) {
      const mark = sites.mark();
      const reply = await server.send(request, { timeoutMs: 2000 });
      assert.equal(reply.status, status, name);
      assert.deepEqual(
        await sites.seenSince(mark),
        { handshakes: 0, requests: 0 },
        name,
      );
      assert.equal(server.log.last()?.decision, "deny", name);
      assert.equal(server.log.last()?.reason, reason, name);
    }
  });

  // What mitmproxy's validate_headers rejects, each on a POST the allowlist
  // allows, so only the framing checks can stop it.
  test("with ambiguous framing is refused, as mitmproxy refuses it", async () => {
    const head =
      "POST /octocat/Hello-World/git-upload-pack HTTP/1.1\r\nHost: github.com\r\n";
    const chunked = "4\r\nabcd\r\n0\r\n\r\n";
    for (const [name, request] of [
      [
        "invalid header name",
        `${head}Bad Header: x\r\nContent-Length: 4\r\n\r\nabcd`,
      ],
      [
        "two Content-Length headers, same value",
        `${head}Content-Length: 4\r\nContent-Length: 4\r\n\r\nabcd`,
      ],
      [
        "two Content-Length headers, different values",
        `${head}Content-Length: 4\r\nContent-Length: 2\r\n\r\nabcd`,
      ],
      ["a Content-Length list", `${head}Content-Length: 4, 4\r\n\r\nabcd`],
      ["a signed Content-Length", `${head}Content-Length: +4\r\n\r\nabcd`],
      [
        "a Content-Length with a leading zero",
        `${head}Content-Length: 04\r\n\r\nabcd`,
      ],
      [
        "two Transfer-Encoding headers",
        `${head}Transfer-Encoding: chunked\r\nTransfer-Encoding: chunked\r\n\r\n${chunked}`,
      ],
      [
        "chunked twice in one header",
        `${head}Transfer-Encoding: chunked, chunked\r\n\r\n${chunked}`,
      ],
      [
        "a coding that doesn't end in chunked",
        `${head}Transfer-Encoding: gzip\r\n\r\n${chunked}`,
      ],
      [
        "an unknown coding",
        `${head}Transfer-Encoding: xchunked\r\n\r\n${chunked}`,
      ],
      [
        "Transfer-Encoding on HTTP/1.0",
        "POST /octocat/Hello-World/git-upload-pack HTTP/1.0\r\nHost: github.com\r\n" +
          `Transfer-Encoding: chunked\r\n\r\n${chunked}`,
      ],
    ] as const) {
      const mark = sites.mark();
      const reply = await server.send(request, {
        host: "github.com",
        timeoutMs: 2000,
      });
      assert.notEqual(reply.status, 200, name);
      assert.deepEqual(
        await sites.seenSince(mark),
        { handshakes: 0, requests: 0 },
        name,
      );
      assert.equal(server.log.last()?.decision, "deny", name);
    }
  });
});

describe("outbound checks", () => {
  const apiGet = "GET /api HTTP/1.1\r\nHost: api.github.com\r\n\r\n";

  test("refuse a private address", async () => {
    const p = await new EgressServerUnderTest({
      forwarder: { ...forwarderOptions(), resolve: resolvesToPrivate },
    }).start();
    try {
      assert.equal(
        (await p.send(apiGet, { host: "api.github.com" })).status,
        502,
      );
      const record = await p.log.recordFor("/api");
      assert.match(record.error ?? "", /isn't public/);
      assert.equal(record.address, null);
    } finally {
      await p.stop();
    }
  });

  test("refuse a name if any of its addresses is private", async () => {
    const p = await new EgressServerUnderTest({
      forwarder: {
        ...forwarderOptions(),
        resolve: resolvesToLoopbackAndPrivate,
      },
    }).start();
    try {
      const mark = sites.mark();
      assert.equal(
        (await p.send(apiGet, { host: "api.github.com" })).status,
        502,
      );
      assert.equal((await sites.seenSince(mark)).handshakes, 0);
    } finally {
      await p.stop();
    }
  });

  test("refuse a name with no address", async () => {
    const p = await new EgressServerUnderTest({
      forwarder: { ...forwarderOptions(), resolve: resolvesToNothing },
    }).start();
    try {
      assert.equal(
        (await p.send(apiGet, { host: "api.github.com" })).status,
        502,
      );
    } finally {
      await p.stop();
    }
  });

  test("refuse a site's certificate from an untrusted CA", async () => {
    const untrusted = new MockSites(issueCertificates(allowlist.hosts));
    const port = await untrusted.start();
    const p = await new EgressServerUnderTest({
      forwarder: { ca: siteCertificates.caCert, port },
    }).start();
    try {
      assert.equal(
        (await p.send(MockSandboxClient.request("GET", "/untrusted"))).status,
        502,
      );
      assert.deepEqual(untrusted.requests, []);
    } finally {
      await p.stop();
      untrusted.stop();
    }
  });
});

describe("a failure anywhere refuses", () => {
  test("in the CONNECT check", async () => {
    const p = await new EgressServerUnderTest({
      allowlist: new MockAllowlist("connect"),
    }).start();
    try {
      const { status, client } = await p.tunnel(
        "registry.npmjs.org:443",
        "registry.npmjs.org",
      );
      client.close();
      assert.equal(status, 403);
      assert.equal(
        (await p.log.recordFor(null, "CONNECT")).reason,
        "the CONNECT check failed",
      );
    } finally {
      await p.stop();
    }
  });

  test("in the request check", async () => {
    const p = await new EgressServerUnderTest({
      allowlist: new MockAllowlist("request"),
      forwarder: forwarderOptions(),
    }).start();
    try {
      const mark = sites.mark();
      assert.equal(
        (await p.send(MockSandboxClient.request("GET", "/fail-check"))).status,
        403,
      );
      assert.deepEqual(await sites.seenSince(mark), {
        handshakes: 0,
        requests: 0,
      });
      assert.equal(
        (await p.log.recordFor("/fail-check")).reason,
        "the request check failed",
      );
    } finally {
      await p.stop();
    }
  });

  test("in the address lookup", async () => {
    const p = await new EgressServerUnderTest({
      forwarder: { ...forwarderOptions(), resolve: throwingResolver },
    }).start();
    try {
      const mark = sites.mark();
      assert.equal(
        (await p.send(MockSandboxClient.request("GET", "/fail-lookup"))).status,
        502,
      );
      assert.deepEqual(await sites.seenSince(mark), {
        handshakes: 0,
        requests: 0,
      });
    } finally {
      await p.stop();
    }
  });

  test("in the log, without letting a refused request through", async () => {
    // /dev/null is a file, so the log can't make its run directory.
    const p = await new EgressServerUnderTest({
      log: new RequestLog("/dev/null", new Date()),
      forwarder: forwarderOptions(),
    }).start();
    try {
      const mark = sites.mark();
      assert.equal(
        (
          await p.send(
            MockSandboxClient.request("PUT", "/fail-log", { body: "x" }),
          )
        ).status,
        403,
      );
      assert.deepEqual(await sites.seenSince(mark), {
        handshakes: 0,
        requests: 0,
      });
    } finally {
      await p.stop();
    }
  });
});

describe("the log", () => {
  test("records every field", async () => {
    await server.send(MockSandboxClient.request("GET", "/fields"));
    const record = await server.log.recordFor("/fields");
    assert.deepEqual(Object.keys(record).sort(), [
      "address",
      "body",
      "bytes",
      "connect",
      "decision",
      "headers",
      "host",
      "method",
      "path",
      "reason",
      "sni",
      "status",
      "time",
    ]);
    assert.ok(!Number.isNaN(Date.parse(record.time)));
  });
});
