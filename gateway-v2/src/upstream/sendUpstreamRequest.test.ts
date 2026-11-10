import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout } from "node:timers/promises";
import {
  createServer,
  request,
  type ClientRequest,
  type IncomingMessage,
} from "node:http";
import type { AddressInfo } from "node:net";
import Fastify, { type FastifyInstance } from "fastify";
import { buildUpstreamRequestOptions } from "./buildUpstreamRequestOptions.ts";
import { LlamaServer } from "./LlamaServer.mock.ts";
import { sendUpstreamRequest } from "./sendUpstreamRequest.ts";
import type { UpstreamRequestOptions } from "./types/UpstreamRequestOptions.ts";

const llama = new LlamaServer();
let app: FastifyInstance;
let appPort: number;
// Where /unreachable forwards: a port nothing listens on.
let closedPort: number;
// What the app logs at warn and above, parsed.
const logLines: Record<string, unknown>[] = [];

before(async () => {
  await llama.start();
  const closed = createServer().listen(0, "127.0.0.1");
  await once(closed, "listening");
  closedPort = (closed.address() as AddressInfo).port;
  closed.close();

  app = Fastify({
    logger: {
      level: "warn",
      stream: { write: (line: string) => logLines.push(JSON.parse(line)) },
    },
  });
  app.post("/forward", (clientRequest, reply) =>
    sendUpstreamRequest(reply, optionsFor(llama.port, clientRequest.body)),
  );
  app.post("/unreachable", (clientRequest, reply) =>
    sendUpstreamRequest(reply, optionsFor(closedPort, clientRequest.body)),
  );
  await app.listen({ port: 0, host: "127.0.0.1" });
  appPort = (app.server.address() as AddressInfo).port;
});

after(async () => {
  await app.close();
  await llama.stop();
});

beforeEach(() => {
  llama.mode = "echo";
  llama.requests.length = 0;
  logLines.length = 0;
});

// pino's numbers: 40 is warn, 50 is error.
function loggedAt(level: number): Record<string, unknown>[] {
  return logLines.filter((line) => line["level"] === level);
}

function optionsFor(port: number, body: unknown): UpstreamRequestOptions {
  return buildUpstreamRequestOptions({
    upstream: { host: "127.0.0.1", port, key: "llama-key" },
    path: "/v1/messages",
    body,
  });
}

// A request from a client that can leave at any point.
function startRequest(): ClientRequest {
  const clientRequest = request({
    port: appPort,
    method: "POST",
    path: "/forward",
    headers: { "content-type": "application/json" },
  });
  clientRequest.on("error", () => {});
  clientRequest.end('{"model":"qwen3.6"}');
  return clientRequest;
}

test("sends llama-server exactly the request it was given, and returns its response", async () => {
  const body = { model: "qwen3.6", max_tokens: 1 };
  const response = await app.inject({
    method: "POST",
    url: "/forward",
    headers: { authorization: "Bearer client-token", "x-app": "cli" },
    payload: body,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["content-type"], "application/json");
  assert.deepEqual(response.json(), body);

  const forwarded = optionsFor(llama.port, body);
  assert.equal(llama.requests.length, 1);
  const [received] = llama.requests;
  assert.equal(received?.method, "POST");
  assert.equal(received?.url, "/v1/messages");
  // Node adds only these two for the connection.
  assert.deepEqual(received?.headers, {
    ...forwarded.headers,
    host: `127.0.0.1:${llama.port}`,
    connection: "keep-alive",
  });
  assert.equal(received?.body, forwarded.body);
  assert.deepEqual(logLines, []);
});

test("passes llama-server's error status and body through, and logs the status alone at warn", async () => {
  llama.mode = "fail";
  const response = await app.inject({
    method: "POST",
    url: "/forward",
    payload: {},
  });
  assert.equal(response.statusCode, 500);
  assert.deepEqual(response.json(), { error: { message: "llama failed" } });
  const warnings = loggedAt(40);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]?.["status"], 500);
  assert.equal(warnings[0]?.["msg"], "upstream answered with an error");
  assert.doesNotMatch(JSON.stringify(logLines), /llama failed/);
});

test("answers 502 when llama-server refuses the gateway's key, without its body", async () => {
  llama.mode = "unauthorized";
  const response = await app.inject({
    method: "POST",
    url: "/forward",
    payload: {},
  });
  assert.equal(response.statusCode, 502);
  assert.equal(
    response.json().message,
    "upstream refused the gateway's key with 401",
  );
  assert.doesNotMatch(response.body, /Invalid API Key/);
  // Logged once, as Fastify's error for the 502, not also as a warning.
  assert.equal(loggedAt(40).length, 0);
  assert.equal(loggedAt(50).length, 1);
});

test("answers 502 when llama-server can't be reached", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/unreachable",
    payload: {},
  });
  assert.equal(response.statusCode, 502);
  assert.match(response.json().message, /ECONNREFUSED/);
});

test(
  "streams the response as it arrives, and drops llama-server's request when the client leaves",
  { timeout: 5000 },
  async () => {
    llama.mode = "hold";
    const clientRequest = startRequest();
    const [response] = (await once(clientRequest, "response")) as [
      IncomingMessage,
    ];
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["content-type"], "text/event-stream");
    // The first event arrives while llama-server's response is still open.
    const [chunk] = (await once(response, "data")) as [Buffer];
    assert.equal(chunk.toString(), "event: message_start\ndata: {}\n\n");

    const closedEarly = once(llama.events, "closedEarly");
    clientRequest.destroy();
    await closedEarly;
  },
);

test(
  "drops llama-server's request when the client leaves after its headers but before its first byte, without logging an error",
  { timeout: 5000 },
  async () => {
    llama.mode = "headersOnly";
    const received = once(llama.events, "request");
    const clientRequest = startRequest();
    await received;
    // Time for llama-server's headers to reach the gateway.
    await setTimeout(50);

    const closedEarly = once(llama.events, "closedEarly");
    clientRequest.destroy();
    await closedEarly;
    await setTimeout(50);
    assert.deepEqual(logLines, []);
  },
);

test(
  "drops llama-server's request when the client leaves before llama-server answers",
  { timeout: 5000 },
  async () => {
    llama.mode = "silent";
    const received = once(llama.events, "request");
    const clientRequest = startRequest();
    await received;

    const closedEarly = once(llama.events, "closedEarly");
    clientRequest.destroy();
    await closedEarly;
  },
);
