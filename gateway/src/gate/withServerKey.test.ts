import { test } from "node:test";
import assert from "node:assert/strict";
import { withServerKey } from "./withServerKey.ts";

const token = "client-token";

test("replaces the client's token with the server's key", () => {
  const client = {
    host: "ltd-gateway:9930",
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
  };
  assert.deepEqual(withServerKey(client, "server-key"), {
    host: "ltd-gateway:9930",
    authorization: "Bearer server-key",
    "content-type": "application/json",
  });
});

test("sends only one credential when the client used x-api-key", () => {
  const forwarded = withServerKey({ "x-api-key": token }, "server-key");
  assert.deepEqual(forwarded, { authorization: "Bearer server-key" });
});

test("leaves the headers it was given unchanged, since they go in the log", () => {
  const client = { authorization: `Bearer ${token}`, "x-api-key": token };
  withServerKey(client, "server-key");
  assert.deepEqual(client, {
    authorization: `Bearer ${token}`,
    "x-api-key": token,
  });
});
