import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomingHttpHeaders } from "node:http";
import { refusalFor, withServerKey } from "./gate.ts";

const token = "client-token";
const allowed = {
  host: "ltd-gateway:9930",
  authorization: `Bearer ${token}`,
};

function statusOf(
  url: string,
  headers: IncomingHttpHeaders = allowed,
  method = "POST",
): number | null {
  return refusalFor(method, url, headers, token)?.status ?? null;
}

test("lets the Messages paths through, with or without beta", () => {
  assert.equal(statusOf("/v1/messages"), null);
  assert.equal(statusOf("/v1/messages?beta=true"), null);
  assert.equal(statusOf("/v1/messages/count_tokens"), null);
  assert.equal(statusOf("/v1/messages/count_tokens?beta=true"), null);
});

test("answers 404 to every other path", () => {
  for (const path of [
    "/",
    "/slots",
    "/props",
    "/apply-template",
    "/tokenize",
    "/metrics",
    "/health",
    "/v1/models",
    "/v1/chat/completions",
  ]) {
    assert.equal(statusOf(path), 404, path);
  }
});

test("doesn't match a path that only resembles an allowed one", () => {
  for (const path of [
    "/v1/messages/",
    "//v1/messages",
    "/v1/messages/../slots",
    "/v1/messages?beta=false",
    "/v1/messages?beta=true&x=1",
    "/V1/MESSAGES",
    "http://llama-server/v1/messages",
  ]) {
    assert.equal(statusOf(path), 404, path);
  }
});

test("answers 404 to other methods, so a browser's preflight fails", () => {
  assert.equal(statusOf("/v1/messages", allowed, "GET"), 404);
  assert.equal(statusOf("/v1/messages", allowed, "OPTIONS"), 404);
});

test("takes the token from either header", () => {
  const { host } = allowed;
  assert.equal(statusOf("/v1/messages", { host, "x-api-key": token }), null);
  assert.equal(
    statusOf("/v1/messages", { host, authorization: `Bearer ${token}` }),
    null,
  );
});

test("answers 401 without exactly the token", () => {
  const { host } = allowed;
  for (const headers of [
    { host },
    { host, authorization: "Bearer another-key" },
    { host, authorization: token },
    { host, authorization: `bearer ${token}` },
    { host, "x-api-key": "another-key" },
    { host, "x-api-key": `Bearer ${token}` },
  ]) {
    assert.equal(statusOf("/v1/messages", headers), 401);
  }
});

test("accepts the names the gateway is reached by, on any port", () => {
  for (const host of [
    "ltd-gateway:9930",
    "ltd-gateway",
    "127.0.0.1:9930",
    "127.0.0.1:19950",
    "localhost:9930",
    "LOCALHOST:9930",
  ]) {
    const headers = { ...allowed, host };
    assert.equal(statusOf("/v1/messages", headers), null, host);
  }
});

test("answers 403 to any other host, as a rebinding page would send", () => {
  for (const host of [
    "evil.example",
    "evil.example:9930",
    "localhost.evil.example:9930",
    "127.0.0.1.evil.example:9930",
    "host.docker.internal:9930",
    "",
  ]) {
    const headers = { ...allowed, host };
    assert.equal(statusOf("/v1/messages", headers), 403, host);
  }
});

test("answers 403 when there's no Host header", () => {
  assert.equal(
    statusOf("/v1/messages", { authorization: `Bearer ${token}` }),
    403,
  );
});

test("checks the host first, then the path, then the token", () => {
  assert.equal(statusOf("/slots", { host: "evil.example" }), 403);
  assert.equal(statusOf("/slots", { host: "ltd-gateway:9930" }), 404);
});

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
