import { test } from "node:test";
import assert from "node:assert/strict";
import { requestSummary } from "./requestSummary.ts";
import type { ExchangeRecord } from "./types/ExchangeRecord.ts";

function record(headers = {}): ExchangeRecord {
  return {
    seq: 7,
    started_at: "2026-11-08T09:08:07.000Z",
    timings_ms: { headers: 900, first_byte: 1000, end: 1800 },
    bytes: { received: 2, forwarded: 2, returned: 2 },
    request: {
      method: "POST",
      path: "/v1/messages",
      headers: { "x-claude-code-request-class": "main", ...headers },
      body: { messages: [] },
    },
    folded: [1],
    forwarded_body: { messages: [] },
    response: { status: 200, headers: {}, body: "{}" },
    error: "client closed the connection before the response ended",
  };
}

test("keeps everything but the headers and bodies, with the status answered", () => {
  assert.deepEqual(requestSummary(record({ "x-api-key": "key" }), 499), {
    seq: 7,
    class: "main",
    method: "POST",
    path: "/v1/messages",
    status: 499,
    started_at: "2026-11-08T09:08:07.000Z",
    timings_ms: { headers: 900, first_byte: 1000, end: 1800 },
    bytes: { received: 2, forwarded: 2, returned: 2 },
    refused: undefined,
    folded: [1],
    error: "client closed the connection before the response ended",
  });
});

test("gives the class as none when the request doesn't name one", () => {
  const sent = record();
  sent.request.headers = {};
  assert.equal(requestSummary(sent, 200).class, "none");
});
