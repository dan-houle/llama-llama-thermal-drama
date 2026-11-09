import { test } from "node:test";
import assert from "node:assert/strict";
import { arrivalRecord } from "./arrivalRecord.ts";

const request = {
  method: "POST",
  path: "/v1/messages",
  headers: { "x-api-key": "client-token" },
};

test("records the request as it arrived, with a JSON body parsed", () => {
  const body = Buffer.from('{"messages":[]}');
  const startedAt = new Date("2026-11-08T09:08:07.000Z");
  assert.deepEqual(arrivalRecord(7, startedAt, request, body), {
    seq: 7,
    started_at: "2026-11-08T09:08:07.000Z",
    timings_ms: {},
    bytes: { received: 15, forwarded: 0, returned: 0 },
    request: { ...request, body: { messages: [] } },
  });
});

test("records a body that isn't JSON as text, and an empty one as null", () => {
  for (const [sent, recorded] of [
    ["not json", "not json"],
    ["", null],
  ] as const) {
    const record = arrivalRecord(1, new Date(), request, Buffer.from(sent));
    assert.equal(record.request.body, recorded, sent);
  }
});
