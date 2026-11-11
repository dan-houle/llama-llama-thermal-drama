// readBody against a local server whose handler reads each request with it
// and answers with what it got.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  createServer,
  request,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { readBody } from "./readBody.ts";

const limit = 1024;
const server = createServer(answer);
let url = "";
let rejections = 0;

function ignore(): void {}

async function answer(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  let read;
  try {
    read = await readBody(req, limit);
  } catch {
    rejections++;
    return;
  }
  res.end(
    JSON.stringify({
      body: read.body === null ? null : read.body.toString("utf8"),
      receivedBytes: read.receivedBytes,
    }),
  );
}

async function sent(body: string): Promise<{
  body: string | null;
  receivedBytes: number;
}> {
  const response = await fetch(url, { method: "POST", body });
  return (await response.json()) as {
    body: string | null;
    receivedBytes: number;
  };
}

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await once(server, "close");
});

test("reads a body whole, up to the limit", async () => {
  assert.deepEqual(await sent("hello"), { body: "hello", receivedBytes: 5 });
  const exact = "x".repeat(limit);
  assert.deepEqual(await sent(exact), { body: exact, receivedBytes: limit });
});

test("reads an empty body as empty", async () => {
  assert.deepEqual(await sent(""), { body: "", receivedBytes: 0 });
});

test("drops a body over the limit, but counts it and answers", async () => {
  const over = "x".repeat(limit * 3 + 1);
  assert.deepEqual(await sent(over), {
    body: null,
    receivedBytes: over.length,
  });
});

test("rejects when the client leaves before the body ends", async () => {
  const before = rejections;
  const req = request(url, {
    method: "POST",
    headers: { "content-length": "100" },
  });
  req.on("error", ignore);
  req.write("partial");
  await sleep(50);
  req.destroy();
  while (rejections === before) await sleep(10);
  assert.equal(rejections, before + 1);
});
