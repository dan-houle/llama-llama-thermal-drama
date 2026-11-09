// logExchange against a LogTape capture: which level each kind of exchange
// gets, and what goes with it.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { MockLogging } from "./configureLogging.mock.ts";
import { logExchange } from "./logExchange.ts";
import type { ExchangeRecord } from "./types/ExchangeRecord.ts";

const logs = new MockLogging();

before(async () => {
  await logs.start();
});

after(async () => {
  await logs.stop();
});

function record(seq: number, changes: Partial<ExchangeRecord>): ExchangeRecord {
  return {
    seq,
    started_at: "2026-11-08T09:08:07.000Z",
    timings_ms: { end: 1834 },
    bytes: { received: 54321, forwarded: 54400, returned: 2345 },
    request: {
      method: "POST",
      path: "/v1/messages",
      headers: { "x-claude-code-request-class": "main", "x-api-key": "token" },
      body: {},
    },
    ...changes,
  };
}

test("logs a forwarded exchange at info, then its record at debug", () => {
  const sent = record(7, {
    rewritten_system_messages: [1],
    forwarded_body: { messages: [] },
  });
  logExchange(sent, 200);
  const [summary, whole] = logs.entries.slice(-2);
  assert.equal(summary?.level, "info");
  assert.equal(
    summary?.message.join(""),
    "request 7: main POST /v1/messages 200 in 1834ms",
  );
  // No headers or bodies.
  assert.deepEqual(summary?.properties, {
    seq: 7,
    class: "main",
    method: "POST",
    path: "/v1/messages",
    status: 200,
    started_at: "2026-11-08T09:08:07.000Z",
    timings_ms: { end: 1834 },
    bytes: { received: 54321, forwarded: 54400, returned: 2345 },
    refused: undefined,
    rewritten_system_messages: [1],
    error: undefined,
  });
  assert.equal(whole?.level, "debug");
  assert.equal(
    whole?.message.join(""),
    "request 7: received 54321 bytes, forwarded 54400, returned 2345",
  );
  assert.deepEqual(whole?.properties["request"], sent.request);
});

test("logs a refused exchange at warning", () => {
  logExchange(record(8, { refused: true }), 401);
  const [summary] = logs.entries.slice(-2);
  assert.equal(summary?.level, "warning");
  assert.equal(
    summary?.message.join(""),
    "request 8: main POST /v1/messages 401 refused",
  );
});

test("logs a failed exchange at error, with why", () => {
  logExchange(
    record(9, { error: "upstream request: connect ECONNREFUSED" }),
    502,
  );
  const [summary] = logs.entries.slice(-2);
  assert.equal(summary?.level, "error");
  assert.equal(
    summary?.message.join(""),
    "request 9: main POST /v1/messages 502 upstream request: connect ECONNREFUSED",
  );
});
