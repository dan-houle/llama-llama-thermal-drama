// GatewayServer against a mock llama-server, with LogTape logging to a
// capture. The gate's and the fold rule's own suites cover their rules.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request, type IncomingMessage } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { foldRequestBody } from "../fold/foldRequestBody.ts";
import { LogCapture } from "../log/configureLogging.mock.ts";
import type { ExchangeRecord } from "../log/types/ExchangeRecord.ts";
import { GatewayServer } from "./GatewayServer.ts";
import { MockLlamaServer } from "./LlamaServer.mock.ts";

const CLIENT_TOKEN = "client-token";
const SERVER_KEY = "server-key";
const MAX_BODY_BYTES = 1024 * 1024;
const llama = new MockLlamaServer();
const logs = new LogCapture();
let llamaPort = 0;

// A GatewayServer in front of the mock llama-server, on a free local port.
class TestGateway {
  url = "";
  private readonly server: GatewayServer;

  constructor(fold: boolean) {
    this.server = new GatewayServer({
      clientToken: CLIENT_TOKEN,
      fold,
      maxBodyBytes: MAX_BODY_BYTES,
      upstream: { host: "127.0.0.1", port: llamaPort, serverKey: SERVER_KEY },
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

let folding: TestGateway;
let plain: TestGateway;

before(async () => {
  await logs.start();
  llamaPort = await llama.start();
  folding = await new TestGateway(true).start();
  plain = await new TestGateway(false).start();
});

after(async () => {
  await folding.stop();
  await plain.stop();
  await llama.stop();
  await logs.stop();
});

const messages = {
  model: "m",
  messages: [
    { role: "user", content: "go" },
    { role: "system", content: "note" },
  ],
};

async function post(
  gateway: TestGateway,
  token: string,
  body: string,
  path = "/v1/messages",
): Promise<{ status: number; text: string }> {
  const response = await fetch(gateway.url + path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": token },
    body,
  });
  return { status: response.status, text: await response.text() };
}

// The whole record of the exchange logged since entry `from`. A forwarded
// exchange is logged before its client has the end of the response.
function recordSince(from: number): ExchangeRecord {
  const whole = logs.entries.slice(from).find((e) => e.level === "debug");
  assert.ok(whole, "no record logged");
  return whole.properties as ExchangeRecord;
}

function ignore(): void {}

test("forwards an allowed request with the server's key, and logs it as it arrived", async () => {
  const logged = logs.entries.length;
  const body = JSON.stringify({ messages: [{ role: "user", content: "go" }] });
  const path = "/v1/messages?beta=true";
  assert.deepEqual(await post(folding, CLIENT_TOKEN, body, path), {
    status: 200,
    text: '{"ok":true}',
  });
  const sent = llama.last();
  assert.equal(sent.path, path);
  assert.equal(sent.body, body);
  assert.equal(sent.headers.authorization, `Bearer ${SERVER_KEY}`);
  const record = recordSince(logged);
  assert.equal(record.request.method, "POST");
  assert.equal(record.request.path, path);
  // As received: the log redacts it when it writes the record.
  assert.equal(record.request.headers["x-api-key"], CLIENT_TOKEN);
  assert.deepEqual(record.request.body, JSON.parse(body));
  assert.equal(record.bytes.received, body.length);
  assert.equal(record.folded, undefined);
});

test("numbers requests in order", async () => {
  const logged = logs.entries.length;
  await post(folding, CLIENT_TOKEN, "{}");
  await post(folding, CLIENT_TOKEN, "{}");
  const seqs = logs.entries
    .slice(logged)
    .filter((entry) => entry.level === "info")
    .map((entry) => Number(entry.properties["seq"]));
  assert.equal(seqs.length, 2);
  assert.equal(seqs[1], (seqs[0] ?? 0) + 1);
});

test("refuses what the gate refuses, without forwarding or reading it", async () => {
  const reached = llama.requests.length;
  const logged = logs.entries.length;
  const { status, text } = await post(folding, "wrong", "{}");
  assert.equal(status, 401);
  assert.equal(llama.requests.length, reached);
  const [summary, whole] = logs.entries.slice(logged);
  assert.equal(summary?.level, "warning");
  assert.match(
    String(summary?.message.join("")),
    /^request \d+: none POST \/v1\/messages 401 refused$/,
  );
  assert.equal(whole?.level, "debug");
  assert.equal(
    whole?.message.join(""),
    `request ${String(whole?.properties["seq"])}: received 0 bytes, ` +
      `forwarded 0, returned ${Buffer.byteLength(text)}`,
  );
  const record = whole?.properties as ExchangeRecord | undefined;
  assert.equal(record?.refused, true);
  assert.equal(record && "body" in record.request, false);
  assert.deepEqual(record?.response, { status: 401, headers: {}, body: text });
  assert.equal(typeof record?.timings_ms.end, "number");
});

test("refuses from the headers, before the body has arrived", async () => {
  const req = request(folding.url + "/v1/messages", {
    method: "POST",
    headers: { "content-length": "100", "x-api-key": "wrong" },
  });
  req.on("error", ignore);
  req.write("partial");
  const [response] = (await once(req, "response")) as [IncomingMessage];
  assert.equal(response.statusCode, 401);
  response.resume();
  req.destroy();
});

test("answers 413 to a body over the limit, and logs it as refused", async () => {
  const reached = llama.requests.length;
  const logged = logs.entries.length;
  const body = "x".repeat(MAX_BODY_BYTES + 1);
  const { status, text } = await post(folding, CLIENT_TOKEN, body);
  assert.equal(status, 413);
  assert.match(text, /request body too large/);
  assert.equal(llama.requests.length, reached);
  const [summary, whole] = logs.entries.slice(logged);
  assert.equal(summary?.level, "warning");
  assert.match(String(summary?.message.join("")), / 413 refused$/);
  const record = whole?.properties as ExchangeRecord | undefined;
  assert.equal(record?.refused, true);
  assert.equal(record?.bytes.received, body.length);
  assert.equal(record && "body" in record.request, false);
  // The connection is still good: the whole body was read.
  assert.equal((await post(folding, CLIENT_TOKEN, "{}")).status, 200);
});

test("forwards the body with the fold rule applied when it's on", async () => {
  const logged = logs.entries.length;
  await post(folding, CLIENT_TOKEN, JSON.stringify(messages));
  const expected = foldRequestBody(messages);
  assert.deepEqual(JSON.parse(llama.last().body), expected?.body);
  assert.deepEqual(recordSince(logged).folded, expected?.folded);
});

test("forwards the body unchanged when the fold rule is off", async () => {
  const logged = logs.entries.length;
  const body = JSON.stringify(messages);
  await post(plain, CLIENT_TOKEN, body);
  assert.equal(llama.last().body, body);
  assert.equal(recordSince(logged).folded, undefined);
});

test("answers 500 when a folded body can't be written back, and logs why", async () => {
  // JSON.parse reads nesting this deep, but JSON.stringify can't write it.
  const nested = "[".repeat(100000) + "]".repeat(100000);
  const body = `{"messages":[{"role":"system","content":"x"}],"x":${nested}}`;
  const reached = llama.requests.length;
  const logged = logs.entries.length;
  assert.equal((await post(folding, CLIENT_TOKEN, body)).status, 500);
  assert.equal(llama.requests.length, reached);
  const [entry, ...rest] = logs.entries.slice(logged);
  assert.equal(rest.length, 0);
  assert.equal(entry?.level, "error");
  assert.match(
    String(entry?.message.join("")),
    /^request \d+: gateway error: /,
  );
});

test("drops a request whose client leaves before sending its body, with a debug line", async () => {
  const reached = llama.requests.length;
  const logged = logs.entries.length;
  const req = request(folding.url + "/v1/messages", {
    method: "POST",
    headers: { "content-length": "100", "x-api-key": CLIENT_TOKEN },
  });
  req.on("error", ignore);
  req.write("partial");
  await sleep(50);
  req.destroy();
  while (logs.entries.length === logged) await sleep(10);
  assert.equal(llama.requests.length, reached);
  const [entry, ...rest] = logs.entries.slice(logged);
  assert.equal(rest.length, 0);
  assert.equal(entry?.level, "debug");
  assert.match(
    String(entry?.message.join("")),
    /^request \d+: POST \/v1\/messages dropped: the client left before its body ended$/,
  );
});

test(
  "drops a request still reading its body when it closes, with a debug line",
  { timeout: 5000 },
  async () => {
    const closing = await new TestGateway(true).start();
    const logged = logs.entries.length;
    const req = request(closing.url + "/v1/messages", {
      method: "POST",
      headers: { "content-length": "100", "x-api-key": CLIENT_TOKEN },
    });
    req.on("error", ignore);
    req.write("partial");
    await sleep(50);
    await closing.stop();
    while (logs.entries.length === logged) await sleep(10);
    const [entry] = logs.entries.slice(logged);
    assert.match(
      String(entry?.message.join("")),
      /dropped: the gateway stopped before its body ended$/,
    );
  },
);

test(
  "logs open exchanges as stopped before close returns, and drops their upstream requests",
  { timeout: 5000 },
  async () => {
    const held = await new TestGateway(true).start();
    llama.mode = "hold";
    try {
      const closedEarly = llama.closedEarly;
      const logged = logs.entries.length;
      const req = request(held.url + "/v1/messages", {
        method: "POST",
        headers: { "x-api-key": CLIENT_TOKEN },
      });
      req.on("error", ignore);
      req.end("{}");
      const [response] = (await once(req, "response")) as [IncomingMessage];
      response.on("error", ignore);
      response.resume();
      await held.stop();
      assert.equal(
        recordSince(logged).error,
        "the gateway stopped before the response ended",
      );
      await sleep(100);
      assert.equal(llama.closedEarly, closedEarly + 1);
    } finally {
      llama.mode = "answer";
    }
  },
);
