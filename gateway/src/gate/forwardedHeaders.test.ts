import { test } from "node:test";
import assert from "node:assert/strict";
import { forwardedHeaders } from "./forwardedHeaders.ts";

const token = "client-token";

test("replaces the client's token with the server's key", () => {
  const client = {
    host: "ltd-gateway:9930",
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "anthropic-version": "2023-06-01",
  };
  assert.deepEqual(forwardedHeaders(client, "server-key"), {
    authorization: "Bearer server-key",
    "content-type": "application/json",
    "anthropic-version": "2023-06-01",
  });
});

test("sends only one credential when the client used x-api-key", () => {
  const forwarded = forwardedHeaders({ "x-api-key": token }, "server-key");
  assert.deepEqual(forwarded, { authorization: "Bearer server-key" });
});

test("drops the client's Host and hop-by-hop headers", () => {
  const client = {
    host: "ltd-gateway:9930",
    connection: "keep-alive",
    "transfer-encoding": "chunked",
    "x-api-key": token,
  };
  assert.deepEqual(forwardedHeaders(client, "server-key"), {
    authorization: "Bearer server-key",
  });
});

test("leaves the headers it was given unchanged, since they go in the log", () => {
  const client = { authorization: `Bearer ${token}`, "x-api-key": token };
  forwardedHeaders(client, "server-key");
  assert.deepEqual(client, {
    authorization: `Bearer ${token}`,
    "x-api-key": token,
  });
});
