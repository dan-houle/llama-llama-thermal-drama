import { test } from "node:test";
import assert from "node:assert/strict";
import { upstreamRequestHeaders } from "./upstreamRequestHeaders.ts";

const token = "client-token";

test("replaces the client's token with the upstream key", () => {
  const client = {
    host: "ltd-gateway:9930",
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "anthropic-version": "2023-06-01",
  };
  assert.deepEqual(upstreamRequestHeaders(client, "upstream-key"), {
    authorization: "Bearer upstream-key",
    "content-type": "application/json",
    "anthropic-version": "2023-06-01",
  });
});

test("sends only one credential when the client used x-api-key", () => {
  const forwarded = upstreamRequestHeaders(
    { "x-api-key": token },
    "upstream-key",
  );
  assert.deepEqual(forwarded, { authorization: "Bearer upstream-key" });
});

test("drops the client's Host and hop-by-hop headers", () => {
  const client = {
    host: "ltd-gateway:9930",
    connection: "keep-alive",
    "transfer-encoding": "chunked",
    "x-api-key": token,
  };
  assert.deepEqual(upstreamRequestHeaders(client, "upstream-key"), {
    authorization: "Bearer upstream-key",
  });
});

test("leaves the headers it was given unchanged, since they go in the log", () => {
  const client = { authorization: `Bearer ${token}`, "x-api-key": token };
  upstreamRequestHeaders(client, "upstream-key");
  assert.deepEqual(client, {
    authorization: `Bearer ${token}`,
    "x-api-key": token,
  });
});
