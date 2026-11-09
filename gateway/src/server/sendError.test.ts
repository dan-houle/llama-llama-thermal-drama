// sendError against a local server whose handler answers with it.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { sendError } from "./sendError.ts";

const server = createServer(answer);
let url = "";
let returned = "";

function answer(_req: IncomingMessage, res: ServerResponse): void {
  returned = sendError(res, 418, "teapot");
}

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await once(server, "close");
});

test("answers with the status and a JSON error, and returns the body", async () => {
  const response = await fetch(url + "/");
  const body = await response.text();
  assert.equal(response.status, 418);
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(body), {
    error: { type: "gateway_error", message: "teapot" },
  });
  assert.equal(body, returned);
});
