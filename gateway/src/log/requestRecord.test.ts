import { test } from "node:test";
import assert from "node:assert/strict";
import { requestRecord } from "./requestRecord.ts";

const headers = { "x-api-key": "client-token" };

test("records the request as it arrived, with a JSON body parsed", () => {
  const body = Buffer.from('{"messages":[]}');
  assert.deepEqual(requestRecord("POST", "/v1/messages", headers, body), {
    method: "POST",
    path: "/v1/messages",
    headers,
    body: { messages: [] },
  });
});

test("records a body that isn't JSON as text, and an empty one as null", () => {
  for (const [sent, recorded] of [
    ["not json", "not json"],
    ["", null],
  ] as const) {
    const record = requestRecord("POST", "/", headers, Buffer.from(sent));
    assert.equal(record.body, recorded, sent);
  }
});

test("leaves the body out when there wasn't one to read", () => {
  const record = requestRecord("GET", "/slots", headers);
  assert.deepEqual(record, { method: "GET", path: "/slots", headers });
  assert.equal("body" in record, false);
});
