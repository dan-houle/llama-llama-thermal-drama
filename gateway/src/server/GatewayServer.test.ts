// GatewayServer alone: its upstream is a stand-in, so nothing goes to
// llama-server, and LogTape logs to a capture. The gate's and the fold rule's
// own suites cover their rules.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { foldRequestBody } from "../fold/foldRequestBody.ts";
import { LogCapture } from "../log/configureLogging.mock.ts";
import type { ExchangeRecord } from "../log/types/ExchangeRecord.ts";
import { CLIENT_TOKEN, GatewayServerUnderTest } from "./GatewayServer.mock.ts";

const folding = new GatewayServerUnderTest(true);
const plain = new GatewayServerUnderTest(false);
const logs = new LogCapture();

before(async () => {
  await logs.start();
  await folding.start();
  await plain.start();
});

after(async () => {
  await folding.stop();
  await plain.stop();
  await logs.stop();
});

const messages = {
  model: "m",
  messages: [
    { role: "user", content: "go" },
    { role: "system", content: "note" },
  ],
};

// Sends a POST with the given token and body, and returns its status and
// response body.
async function post(
  gateway: GatewayServerUnderTest,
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

function ignore(): void {}

test("hands an allowed request to its upstream, recorded as it arrived", async () => {
  const body = JSON.stringify({ messages: [{ role: "user", content: "go" }] });
  const path = "/v1/messages?beta=true";
  assert.equal(
    (await post(folding, CLIENT_TOKEN, body, path)).text,
    "forwarded",
  );
  const { headers, body: forwarded, record } = folding.upstream.last();
  assert.equal(headers["x-api-key"], CLIENT_TOKEN);
  assert.equal(forwarded.toString(), body);
  assert.equal(record.request.method, "POST");
  assert.equal(record.request.path, path);
  // As received: the log redacts it when it writes the record.
  assert.equal(record.request.headers["x-api-key"], CLIENT_TOKEN);
  assert.deepEqual(record.request.body, JSON.parse(body));
});

test("numbers requests in order", async () => {
  await post(folding, CLIENT_TOKEN, "{}");
  const first = folding.upstream.last().record.seq;
  await post(folding, CLIENT_TOKEN, "{}");
  assert.equal(folding.upstream.last().record.seq, first + 1);
});

test("refuses what the gate refuses, without forwarding it", async () => {
  const forwarded = folding.upstream.forwardings.length;
  const logged = logs.entries.length;
  const { status, text } = await post(folding, "wrong", "{}");
  assert.equal(status, 401);
  assert.equal(folding.upstream.forwardings.length, forwarded);
  const [summary, whole] = logs.entries.slice(logged);
  assert.equal(summary?.level, "warning");
  assert.match(
    String(summary?.message.join("")),
    /^request \d+: none POST \/v1\/messages 401 refused$/,
  );
  assert.equal(whole?.level, "debug");
  assert.equal(
    whole?.message.join(""),
    `request ${String(whole?.properties["seq"])}: received 2 bytes, ` +
      `forwarded 0, returned ${Buffer.byteLength(text)}`,
  );
  const record = whole?.properties as ExchangeRecord | undefined;
  assert.equal(record?.refused, true);
  assert.deepEqual(record?.response, { status: 401, headers: {}, body: text });
  assert.equal(typeof record?.timings_ms.end, "number");
});

test("forwards the body with the fold rule applied when it's on", async () => {
  await post(folding, CLIENT_TOKEN, JSON.stringify(messages));
  const expected = foldRequestBody("POST", "/v1/messages", messages);
  const { body, record } = folding.upstream.last();
  assert.deepEqual(JSON.parse(body.toString()), expected?.body);
  assert.deepEqual(record.folded, expected?.folded);
  assert.deepEqual(record.forwarded_body, expected?.body);
});

test("forwards the body unchanged when the fold rule is off", async () => {
  const body = JSON.stringify(messages);
  await post(plain, CLIENT_TOKEN, body);
  const { body: forwarded, record } = plain.upstream.last();
  assert.equal(forwarded.toString(), body);
  assert.equal(record.folded, undefined);
});

test("answers 500 when handling a request fails, and logs why", async () => {
  folding.upstream.failing = true;
  try {
    const logged = logs.entries.length;
    assert.equal((await post(folding, CLIENT_TOKEN, "{}")).status, 500);
    const [entry] = logs.entries.slice(logged);
    assert.equal(entry?.level, "error");
    assert.match(
      String(entry?.message.join("")),
      /^request \d+: gateway error: boom$/,
    );
  } finally {
    folding.upstream.failing = false;
  }
});

test("drops a request whose client leaves before sending its body", async () => {
  const forwarded = folding.upstream.forwardings.length;
  const logged = logs.entries.length;
  const req = request(folding.url + "/v1/messages", {
    method: "POST",
    headers: { "content-length": "100" },
  });
  req.on("error", ignore);
  req.write("partial");
  await sleep(50);
  req.destroy();
  await sleep(100);
  assert.equal(folding.upstream.forwardings.length, forwarded);
  assert.equal(logs.entries.length, logged);
});
