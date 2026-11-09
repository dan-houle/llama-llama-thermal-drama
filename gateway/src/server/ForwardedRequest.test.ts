// ForwardedRequest alone, against a mock llama-server. A local server stands
// in for GatewayServer and hands each request straight to a ForwardedRequest.
import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  createServer,
  request,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { LogCapture } from "../log/configureLogging.mock.ts";
import type { ExchangeRecord } from "../log/types/ExchangeRecord.ts";
import { ForwardedRequest } from "./ForwardedRequest.ts";
import { MockLlamaServer } from "./LlamaServer.mock.ts";
import type { LlamaUpstreamOptions } from "./types/LlamaUpstreamOptions.ts";

const llama = new MockLlamaServer();
const logs = new LogCapture();
const options: LlamaUpstreamOptions = {
  host: "127.0.0.1",
  port: 0,
  serverKey: "server-key",
};
const gateway = createServer(forward);
let url = "";
let seq = 0;
// Makes the gateway's next writeHead throw, as one rejecting a header would.
let failRelay = false;

function ignore(): void {}

async function forward(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const body = Buffer.concat(chunks);
  const record: ExchangeRecord = {
    seq: ++seq,
    started_at: new Date().toISOString(),
    timings_ms: {},
    bytes: { received: body.length, forwarded: 0, returned: 0 },
    request: {
      method: req.method ?? "",
      path: req.url ?? "",
      headers: {},
      body: null,
    },
  };
  if (failRelay) {
    mock.method(res, "writeHead").mock.mockImplementationOnce(() => {
      throw new Error("bad header");
    });
  }
  const forwarding = {
    res,
    record,
    started: performance.now(),
    headers: req.headers,
    body,
  };
  new ForwardedRequest(forwarding, options).send();
}

before(async () => {
  await logs.start();
  options.port = await llama.start();
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  url = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
});

after(async () => {
  gateway.closeAllConnections();
  gateway.close();
  await llama.stop();
  await logs.stop();
});

test("sends the request with the server's key and the body's exact length", async () => {
  // No content-length, so the client sends the body chunked.
  const req = request(url + "/v1/messages?beta=true", {
    method: "POST",
    headers: {
      "x-api-key": "client-token",
      "content-type": "application/json",
    },
  });
  req.write('{"a":');
  req.end("1}");
  const [response] = (await once(req, "response")) as [IncomingMessage];
  response.resume();
  await once(response, "end");
  const sent = llama.last();
  assert.equal(sent.method, "POST");
  assert.equal(sent.path, "/v1/messages?beta=true");
  assert.equal(sent.body, '{"a":1}');
  assert.equal(sent.headers.authorization, "Bearer server-key");
  assert.equal(sent.headers["x-api-key"], undefined);
  assert.equal(sent.headers["content-length"], "7");
  assert.equal(sent.headers["transfer-encoding"], undefined);
  const record = await logs.recordFor(seq);
  assert.ok(!JSON.stringify(record).includes(options.serverKey));
});

test("streams the response back and logs it at info", async () => {
  const response = await fetch(url + "/v1/messages", {
    method: "POST",
    body: "{}",
  });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '{"ok":true}');
  const record = await logs.recordFor(seq);
  assert.equal(record.response?.status, 200);
  assert.equal(record.response?.body, '{"ok":true}');
  assert.equal(record.response?.headers["content-type"], "application/json");
  for (const timing of ["headers", "first_byte", "end"] as const) {
    assert.equal(typeof record.timings_ms[timing], "number", timing);
  }
  assert.equal(record.error, undefined);
  assert.deepEqual(record.bytes, { received: 2, forwarded: 2, returned: 11 });
  const whole = logs.entries.find(
    (entry) => entry.level === "debug" && entry.properties["seq"] === seq,
  );
  assert.equal(
    whole?.message.join(""),
    `request ${seq}: received 2 bytes, forwarded 2, returned 11`,
  );
  const entry = await logs.summaryFor(seq);
  assert.equal(entry.level, "info");
  assert.equal(
    entry.message.join(""),
    `request ${seq}: none POST /v1/messages 200 in ${record.timings_ms.end}ms`,
  );
});

test("answers 502 when llama-server can't be reached, and logs an error", async () => {
  const port = options.port;
  options.port = 9; // nothing listens there
  try {
    const response = await fetch(url + "/v1/messages", {
      method: "POST",
      body: "{}",
    });
    assert.equal(response.status, 502);
    const answer = await response.text();
    const record = await logs.recordFor(seq);
    assert.match(record.error ?? "", /^upstream request: /);
    assert.equal(record.response, undefined);
    assert.equal(record.bytes.returned, Buffer.byteLength(answer));
    const entry = await logs.summaryFor(seq);
    assert.equal(entry.level, "error");
    assert.match(
      entry.message.join(""),
      /^request \d+: none POST \/v1\/messages 502 upstream request: /,
    );
  } finally {
    options.port = port;
  }
});

test("answers 502 when relaying the response throws, and logs an error", async () => {
  failRelay = true;
  try {
    const response = await fetch(url + "/v1/messages", {
      method: "POST",
      body: "{}",
    });
    assert.equal(response.status, 502);
    assert.match(await response.text(), /gateway failed/);
    const record = await logs.recordFor(seq);
    assert.equal(record.error, "gateway: bad header");
    const summary = await logs.summaryFor(seq);
    assert.equal(summary.level, "error");
    assert.equal(summary.properties["status"], 502);
  } finally {
    failRelay = false;
  }
});

test(
  "drops the upstream request when the client leaves mid-response",
  { timeout: 5000 },
  async () => {
    llama.mode = "hold";
    try {
      const closedEarly = llama.closedEarly;
      const req = request(url + "/v1/messages", { method: "POST" });
      req.end("{}");
      await once(req, "response");
      req.destroy();
      const record = await logs.recordFor(seq);
      assert.match(record.error ?? "", /^client closed/);
      assert.equal(record.bytes.returned, 1); // the one chunk sent
      assert.equal((await logs.summaryFor(seq)).level, "error");
      await sleep(100);
      assert.equal(llama.closedEarly, closedEarly + 1);
    } finally {
      llama.mode = "answer";
    }
  },
);

test(
  "logs 499 when the client leaves before llama-server answers",
  { timeout: 5000 },
  async () => {
    llama.mode = "silent";
    try {
      const closedEarly = llama.closedEarly;
      const reached = llama.requests.length;
      const req = request(url + "/v1/messages", { method: "POST" });
      req.on("error", ignore);
      req.end("{}");
      while (llama.requests.length === reached) await sleep(10);
      req.destroy();
      const summary = await logs.summaryFor(seq);
      assert.equal(summary.level, "error");
      assert.equal(summary.properties["status"], 499);
      assert.match(String(summary.properties["error"]), /^client closed/);
      await sleep(100);
      assert.equal(llama.closedEarly, closedEarly + 1);
    } finally {
      llama.mode = "answer";
    }
  },
);

test(
  "cuts the response off when llama-server fails mid-response",
  { timeout: 5000 },
  async () => {
    llama.mode = "abort";
    try {
      const req = request(url + "/v1/messages", { method: "POST" });
      req.end("{}");
      const [response] = (await once(req, "response")) as [IncomingMessage];
      response.resume();
      await assert.rejects(once(response, "end"), { code: "ECONNRESET" });
      const record = await logs.recordFor(seq);
      assert.match(record.error ?? "", /^upstream response: /);
      assert.equal((await logs.summaryFor(seq)).level, "error");
    } finally {
      llama.mode = "answer";
    }
  },
);
