import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { FastifyInstance } from "fastify";
import { countTokensRequest } from "../anthropic/anthropicRequests.mock.ts";
import { buildApp } from "../buildApp.ts";
import { defaults } from "../config/defaults.ts";
import { LlamaServer } from "../upstream/LlamaServer.mock.ts";

const llama = new LlamaServer();
let app: FastifyInstance;

before(async () => {
  await llama.start();
  app = buildApp(
    {
      ...defaults,
      GATEWAY_CLIENT_TOKEN: "client-token",
      UPSTREAM_PORT: llama.port,
    },
    "llama-key",
  );
});

after(async () => {
  await app.close();
  await llama.stop();
});

async function statusCodeFor(
  url: string,
  headers: Record<string, string>,
): Promise<number> {
  const response = await app.inject({
    method: "POST",
    url,
    headers: { "anthropic-version": "2023-06-01", ...headers },
    payload: countTokensRequest,
  });
  return response.statusCode;
}

test("forwards a request with the token as a bearer token", async () => {
  assert.equal(
    await statusCodeFor("/anthropic/v1/messages/count_tokens", {
      authorization: "Bearer client-token",
    }),
    200,
  );
});

test("answers 401 to a request without exactly the token, and forwards none", async () => {
  const forwarded = llama.requests.length;
  for (const headers of [
    {},
    { authorization: "Bearer other-token" },
    { authorization: "client-token" },
    { authorization: "bearer client-token" },
    { authorization: "Bearer client-token " },
    { authorization: "Bearer llama-key" },
    { "x-api-key": "client-token" },
  ]) {
    assert.equal(
      await statusCodeFor("/anthropic/v1/messages", headers),
      401,
      JSON.stringify(headers),
    );
  }
  assert.equal(llama.requests.length, forwarded);
});

test("checks the host and path before the token", async () => {
  assert.equal(
    await statusCodeFor("/anthropic/v1/messages", { host: "evil.example" }),
    404,
  );
  assert.equal(await statusCodeFor("/slots", {}), 404);
});
