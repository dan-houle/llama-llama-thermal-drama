import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";
import { countTokensRequest } from "./anthropic/anthropicRequests.mock.ts";
import { buildApp } from "./buildApp.ts";
import { defaults } from "./config/defaults.ts";
import { LlamaServer } from "./upstream/LlamaServer.mock.ts";

// Answers 200 to anything forwarded, with a CORS header.
const llama = new LlamaServer();
let app: FastifyInstance;
let appPort: number;

before(async () => {
  await llama.start();
  // Closing ends open connections, so a test that fails with a request still
  // sending its body doesn't hold up the rest.
  app = buildApp(
    { ...defaults, UPSTREAM_PORT: llama.port, UPSTREAM_KEY: "llama-key" },
    { forceCloseConnections: true },
  );
  await app.listen({ port: 0, host: "127.0.0.1" });
  appPort = (app.server.address() as AddressInfo).port;
});

after(async () => {
  await app.close();
  await llama.stop();
});

const auth = { authorization: `Bearer ${defaults.GATEWAY_CLIENT_TOKEN}` };
const messagesUrl = "/anthropic/v1/messages";

test("answers 413 to a body over GATEWAY_MAX_BODY_MB", async (t) => {
  const smallApp = buildApp({
    ...defaults,
    GATEWAY_MAX_BODY_MB: 1,
    UPSTREAM_KEY: "llama-key",
  });
  t.after(() => smallApp.close());
  const response = await smallApp.inject({
    method: "POST",
    url: messagesUrl,
    headers: {
      ...auth,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    payload: JSON.stringify({ text: "x".repeat(1024 * 1024) }),
  });
  assert.equal(response.statusCode, 413);
});

// A web page can send these cross-origin without a preflight: a POST with no
// headers of its own and one of three content types.
test("forwards no request a web page can send without a preflight", async () => {
  const forwarded = llama.requests.length;
  const body = JSON.stringify(countTokensRequest);
  for (const contentType of [
    "text/plain",
    "application/x-www-form-urlencoded",
    "multipart/form-data; boundary=x",
  ]) {
    const response = await app.inject({
      method: "POST",
      url: messagesUrl,
      headers: { "content-type": contentType },
      payload: body,
    });
    assert.equal(response.statusCode, 401, contentType);
  }
  assert.equal(llama.requests.length, forwarded);
});

test("answers a preflight 404, without CORS headers", async () => {
  const response = await app.inject({
    method: "OPTIONS",
    url: messagesUrl,
    headers: {
      origin: "https://evil.example",
      "access-control-request-method": "POST",
      "access-control-request-headers":
        "authorization,anthropic-version,content-type",
    },
  });
  assert.equal(response.statusCode, 404);
  assert.deepEqual(corsHeaderNames(response.headers), []);
});

test("passes no CORS header from llama-server back to the client", async () => {
  const response = await app.inject({
    method: "POST",
    url: `${messagesUrl}/count_tokens`,
    headers: { ...auth, "anthropic-version": "2023-06-01" },
    payload: countTokensRequest,
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(corsHeaderNames(response.headers), []);
});

test(
  "refuses a missing token, or a body that isn't JSON, before the body arrives",
  { timeout: 5000 },
  async () => {
    assert.equal(
      await statusBeforeBody({ "content-type": "application/json" }),
      401,
    );
    assert.equal(
      await statusBeforeBody({ ...auth, "content-type": "text/plain" }),
      415,
    );
  },
);

function corsHeaderNames(headers: Record<string, unknown>): string[] {
  return Object.keys(headers).filter((name) =>
    name.startsWith("access-control-"),
  );
}

// Sends the headers of a large body, then none of it.
async function statusBeforeBody(
  headers: Record<string, string>,
): Promise<number | undefined> {
  const clientRequest = request({
    port: appPort,
    method: "POST",
    path: messagesUrl,
    headers: {
      ...headers,
      "anthropic-version": "2023-06-01",
      "content-length": String(1024 * 1024),
    },
  });
  clientRequest.on("error", () => {});
  clientRequest.flushHeaders();
  const [response] = (await once(clientRequest, "response")) as [
    IncomingMessage,
  ];
  clientRequest.destroy();
  return response.statusCode;
}
