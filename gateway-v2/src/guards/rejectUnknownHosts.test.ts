import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../buildApp.ts";
import { defaults } from "../config/defaults.ts";
import { countTokensRequest } from "../anthropic/anthropicRequests.mock.ts";
import { LlamaServer } from "../upstream/LlamaServer.mock.ts";

const llama = new LlamaServer();
before(() => llama.start());
after(() => llama.stop());

function testApp(): FastifyInstance {
  return buildApp({
    ...defaults,
    UPSTREAM_PORT: llama.port,
    UPSTREAM_KEY: "llama-key",
  });
}

async function statusCodeForHost(
  app: FastifyInstance,
  host: string,
  payload: object,
): Promise<number> {
  const response = await app.inject({
    method: "POST",
    url: "/anthropic/v1/messages/count_tokens",
    headers: {
      host,
      authorization: `Bearer ${defaults.GATEWAY_CLIENT_TOKEN}`,
      "anthropic-version": "2023-06-01",
    },
    payload,
  });
  return response.statusCode;
}

test("routes requests to localhost, 127.0.0.1 or ltd-gateway, on any port", async (t) => {
  const app = testApp();
  t.after(() => app.close());
  for (const host of [
    "localhost",
    "localhost:9929",
    "127.0.0.1",
    "127.0.0.1:9929",
    "ltd-gateway",
    "ltd-gateway:9930",
    "LocalHost:9929",
  ]) {
    assert.equal(
      await statusCodeForHost(app, host, countTokensRequest),
      200,
      host,
    );
  }
});

test("answers 404 to any other host", async (t) => {
  const app = testApp();
  t.after(() => app.close());
  for (const host of [
    "evil.example",
    "evil.example:9929",
    "localhost.evil.example",
    "127.0.0.1.evil.example:9929",
    "localhost.",
    "[::1]:9929",
    "ltd-gateway.evil.example:9930",
  ]) {
    assert.equal(
      await statusCodeForHost(app, host, countTokensRequest),
      404,
      host,
    );
  }
});

test("answers an unknown host exactly as an unknown path", async (t) => {
  const app = testApp();
  t.after(() => app.close());
  const cases: [string, string][] = [
    ["evil.example:9929", "/anthropic/v1/messages/count_tokens"],
    ["evil.example:9929", "/slots"],
    ["localhost:9929", "/slots"],
  ];
  for (const [host, url] of cases) {
    const response = await app.inject({
      method: "POST",
      url,
      headers: { host },
      payload: countTokensRequest,
    });
    assert.deepEqual(
      response.json(),
      {
        message: `Route POST:${url} not found`,
        error: "Not Found",
        statusCode: 404,
      },
      `${host} ${url}`,
    );
  }
});

test("checks the host before the body", async (t) => {
  const app = testApp();
  t.after(() => app.close());
  assert.equal(await statusCodeForHost(app, "localhost:9929", {}), 400);
  assert.equal(await statusCodeForHost(app, "evil.example:9929", {}), 404);
});
