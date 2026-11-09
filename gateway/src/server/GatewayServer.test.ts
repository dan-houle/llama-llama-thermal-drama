// GatewayServer alone: its upstream is a stand-in, so nothing goes to
// llama-server, and LogTape logs to a capture. The gate's and the fold rule's
// own suites cover their rules.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request, type IncomingMessage } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { foldRequestBody } from "../fold/foldRequestBody.ts";
import { LogCapture } from "../log/configureLogging.mock.ts";
import type { ExchangeRecord } from "../log/types/ExchangeRecord.ts";
import {
  CLIENT_TOKEN,
  GatewayServerUnderTest,
  MAX_BODY_BYTES,
} from "./GatewayServer.mock.ts";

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

test("hands an allowed request to its upstream, as it arrived", async () => {
  const body = JSON.stringify({ messages: [{ role: "user", content: "go" }] });
  const path = "/v1/messages?beta=true";
  assert.equal(
    (await post(folding, CLIENT_TOKEN, body, path)).text,
    "forwarded",
  );
  const forwarding = folding.upstream.last();
  assert.equal(forwarding.body.toString(), body);
  assert.equal(forwarding.received, body.length);
  assert.equal(forwarding.fold, null);
  assert.equal(forwarding.request.method, "POST");
  assert.equal(forwarding.request.path, path);
  // As received: the log redacts it when it writes the record.
  assert.equal(forwarding.request.headers["x-api-key"], CLIENT_TOKEN);
  assert.deepEqual(forwarding.request.body, JSON.parse(body));
  assert.equal(forwarding.signal.aborted, false);
});

test("numbers requests in order", async () => {
  await post(folding, CLIENT_TOKEN, "{}");
  const first = folding.upstream.last().arrival.seq;
  await post(folding, CLIENT_TOKEN, "{}");
  assert.equal(folding.upstream.last().arrival.seq, first + 1);
});

test("refuses what the gate refuses, without forwarding or reading it", async () => {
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
  const forwarded = folding.upstream.forwardings.length;
  const logged = logs.entries.length;
  const body = "x".repeat(MAX_BODY_BYTES + 1);
  const { status, text } = await post(folding, CLIENT_TOKEN, body);
  assert.equal(status, 413);
  assert.match(text, /request body over \d+(\.\d+)? MiB/);
  assert.equal(folding.upstream.forwardings.length, forwarded);
  const [summary, whole] = logs.entries.slice(logged);
  assert.equal(summary?.level, "warning");
  assert.match(String(summary?.message.join("")), / 413 refused$/);
  const record = whole?.properties as ExchangeRecord | undefined;
  assert.equal(record?.refused, true);
  assert.equal(record?.bytes.received, body.length);
  assert.equal(record && "body" in record.request, false);
  // The connection is still good: the whole body was read.
  assert.equal((await post(folding, CLIENT_TOKEN, "{}")).text, "forwarded");
});

test("forwards the body with the fold rule applied when it's on", async () => {
  await post(folding, CLIENT_TOKEN, JSON.stringify(messages));
  const expected = foldRequestBody("POST", "/v1/messages", messages);
  const { body, fold } = folding.upstream.last();
  assert.deepEqual(JSON.parse(body.toString()), expected?.body);
  assert.deepEqual(fold, expected);
});

test("forwards the body unchanged when the fold rule is off", async () => {
  const body = JSON.stringify(messages);
  await post(plain, CLIENT_TOKEN, body);
  const forwarding = plain.upstream.last();
  assert.equal(forwarding.body.toString(), body);
  assert.equal(forwarding.fold, null);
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

test("drops a request whose client leaves before sending its body, with a debug line", async () => {
  const forwarded = folding.upstream.forwardings.length;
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
  assert.equal(folding.upstream.forwardings.length, forwarded);
  const [entry, ...rest] = logs.entries.slice(logged);
  assert.equal(rest.length, 0);
  assert.equal(entry?.level, "debug");
  assert.match(
    String(entry?.message.join("")),
    /^request \d+: POST \/v1\/messages dropped: the client left before its body ended$/,
  );
});

test("logs a request still reading its body as dropped before close returns", async () => {
  const closing = await new GatewayServerUnderTest(true).start();
  const logged = logs.entries.length;
  const req = request(closing.url + "/v1/messages", {
    method: "POST",
    headers: { "content-length": "100", "x-api-key": CLIENT_TOKEN },
  });
  req.on("error", ignore);
  req.write("partial");
  await sleep(50);
  await closing.stop();
  const entry = logs.entries.slice(logged).find((e) => e.level === "debug");
  assert.match(
    String(entry?.message.join("")),
    /dropped: the gateway stopped before its body ended$/,
  );
  req.destroy();
});

test("aborts open exchanges' signal when it closes", async () => {
  const held = await new GatewayServerUnderTest(true).start();
  held.upstream.holding = true;
  const pending = post(held, CLIENT_TOKEN, "{}");
  pending.catch(ignore);
  while (held.upstream.forwardings.length === 0) await sleep(10);
  await held.stop();
  assert.equal(held.upstream.last().signal.aborted, true);
  await assert.rejects(pending);
});
