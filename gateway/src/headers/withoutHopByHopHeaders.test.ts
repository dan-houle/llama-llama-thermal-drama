import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutHopByHopHeaders } from "./withoutHopByHopHeaders.ts";

test("drops the hop-by-hop headers and keeps the rest", () => {
  const headers = {
    host: "ltd-gateway:9930",
    "content-type": "application/json",
    "content-length": "2",
    connection: "keep-alive",
    "keep-alive": "timeout=5",
    "proxy-authenticate": "Basic",
    "proxy-authorization": "Basic x",
    "proxy-connection": "keep-alive",
    te: "trailers",
    trailer: "x-checksum",
    "transfer-encoding": "chunked",
    upgrade: "h2c",
  };
  assert.deepEqual(withoutHopByHopHeaders(headers), {
    host: "ltd-gateway:9930",
    "content-type": "application/json",
    "content-length": "2",
  });
});

test("drops the headers Connection names, whatever their case", () => {
  const headers = {
    connection: "close, X-Hop ,x-other",
    "x-hop": "1",
    "x-other": "2",
    "x-kept": "3",
  };
  assert.deepEqual(withoutHopByHopHeaders(headers), { "x-kept": "3" });
});

test("leaves the headers it was given unchanged", () => {
  const headers = { connection: "close", "x-kept": "1" };
  withoutHopByHopHeaders(headers);
  assert.deepEqual(headers, { connection: "close", "x-kept": "1" });
});
