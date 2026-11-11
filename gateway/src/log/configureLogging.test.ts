// configureLogging against a temporary directory: what reaches the log file
// and the console.
import { after, afterEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { dispose, getLogger, reset, type LogLevel } from "@logtape/logtape";
import { configureLogging } from "./configureLogging.ts";
import type { ExchangeRecord } from "./types/ExchangeRecord.ts";
import type { LoggingOptions } from "./types/LoggingOptions.ts";

const root = mkdtempSync(join(tmpdir(), "ltd-gateway-logging-test-"));
const gateway = getLogger(["gateway"]);

after(() => {
  rmSync(root, { recursive: true, force: true });
});

afterEach(async () => {
  await reset();
});

function record(changes: Partial<ExchangeRecord["request"]>): ExchangeRecord {
  return {
    seq: 1,
    started_at: "2026-11-08T09:08:07.000Z",
    timings_ms: { end: 5 },
    bytes: { received: 0, forwarded: 0, returned: 0 },
    request: {
      method: "POST",
      path: "/v1/messages",
      headers: {},
      body: null,
      ...changes,
    },
  };
}

function options(
  name: string,
  level: LogLevel = "debug",
  maxBytes = 1024 * 1024,
  rotatedFilesKept = 2,
): LoggingOptions {
  const file = join(root, name, "gateway.jsonl");
  return { file, maxBytes, rotatedFilesKept, level };
}

// Every console line printed during the test, at any level.
function printed(t: TestContext): string[] {
  const lines: string[] = [];
  for (const method of ["debug", "info", "warn", "error"] as const) {
    t.mock.method(console, method, (line: string) => lines.push(line));
  }
  return lines;
}

// The JSON lines in a log file.
function linesOf(file: string): Record<string, unknown>[] {
  const lines: Record<string, unknown>[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line !== "") lines.push(JSON.parse(line));
  }
  return lines;
}

// Logs through a freshly configured log, and returns the lines the log file
// holds once it's flushed.
async function written(
  settings: LoggingOptions,
  log: () => void,
): Promise<Record<string, unknown>[]> {
  await configureLogging(settings);
  log();
  await dispose();
  return linesOf(settings.file);
}

test("writes each entry as a JSON line: LogTape's fields, then its properties", async (t) => {
  printed(t);
  const [line] = await written(options("fields"), () => {
    gateway.debug("{seq} {request.path}", { ...record({}) });
  });
  assert.equal(typeof line?.["@timestamp"], "string");
  assert.equal(line?.["level"], "DEBUG");
  assert.equal(line?.["logger"], "gateway");
  assert.equal(line?.["message"], '1 "/v1/messages"');
  assert.deepEqual(line?.["request"], record({}).request);
});

test("redacts credentials", async (t) => {
  printed(t);
  const headers = {
    host: "ltd-gateway:9930",
    authorization: "Bearer a",
    "x-api-key": "b",
    "proxy-authorization": "Basic c",
    cookie: "d",
  };
  const [line] = await written(options("redacted"), () => {
    gateway.debug("{seq}", { ...record({ headers }) });
  });
  assert.deepEqual((line?.["request"] as ExchangeRecord["request"]).headers, {
    host: "ltd-gateway:9930",
    authorization: "<redacted>",
    "x-api-key": "<redacted>",
    "proxy-authorization": "<redacted>",
    cookie: "<redacted>",
  });
});

test("keeps a long or deeply nested body whole", async (t) => {
  printed(t);
  const messages: unknown[] = [];
  for (let i = 0; i < 1500; i++)
    messages.push({ role: "user", content: `${i}` });
  let nested: unknown = "bottom";
  for (let i = 0; i < 50; i++) nested = { inner: nested };
  const sent = record({ body: { messages, nested } });
  const [line] = await written(options("whole"), () => {
    gateway.debug("{seq}", { ...sent });
  });
  assert.deepEqual(line?.["request"], sent.request);
});

test("rotates the log at its size limit and keeps that many old files", async (t) => {
  printed(t);
  const settings = options("rotated", "debug", 500, 2);
  await configureLogging(settings);
  // Logged apart, as requests end: entries logged in the same tick are written,
  // and checked against the size, together.
  for (let seq = 1; seq <= 8; seq++) {
    gateway.debug("{seq}", { ...record({}), seq });
    await sleep(5);
  }
  await dispose();
  const kept = [settings.file, `${settings.file}.1`, `${settings.file}.2`];
  for (const file of kept) assert.ok(existsSync(file), file);
  assert.ok(!existsSync(`${settings.file}.3`));
  assert.equal(linesOf(settings.file).at(-1)?.["seq"], 8);
  assert.notEqual(linesOf(`${settings.file}.2`)[0]?.["seq"], 1);
});

test("logs at its level and above, to the console and the file alike", async (t) => {
  const lines = printed(t);
  const logged = await written(options("level", "warning"), () => {
    gateway.info("started");
    gateway.debug("{seq} record", { seq: 1 });
    gateway.info("{seq} forwarded", { seq: 1 });
    gateway.warning("{seq} refused", { seq: 2 });
    gateway.error("{seq} failed", { seq: 3 });
  });
  assert.deepEqual(
    logged.map((line) => line["message"]),
    ["2 refused", "3 failed"],
  );
  assert.equal(lines.length, 2);
  assert.match(lines[0] ?? "", /\[WRN\] gateway: 2 refused$/);
  assert.match(lines[1] ?? "", /\[ERR\] gateway: 3 failed$/);
});

test("prints only the message, not the properties logged with it", async (t) => {
  const lines = printed(t);
  await configureLogging(options("message"));
  gateway.debug("{seq} record", { ...record({ body: "the body" }) });
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? "", /\[DBG\] gateway: 1 record$/);
});

test("prints each message with the UTC time, level and category", async (t) => {
  const lines = printed(t);
  await configureLogging(options("console"));
  gateway.info("listening on {address}", { address: "127.0.0.1:9930" });
  assert.equal(lines.length, 1);
  assert.match(
    lines[0] ?? "",
    /^\d{2}:\d{2}:\d{2}\.\d{3}Z \[INF\] gateway: listening on 127\.0\.0\.1:9930$/,
  );
});

test("escapes control characters a request sends", async (t) => {
  const lines = printed(t);
  await configureLogging(options("escaped"));
  gateway.info("{path}", { path: "/v1/\x1b[2Jmessages" });
  assert.match(lines[0] ?? "", /gateway: \/v1\/\\x1b\[2Jmessages$/);
});

test("fails when the log's directory can't be made", async () => {
  // /dev/null is a file, so nothing can be made under it.
  const settings = {
    ...options("none"),
    file: "/dev/null/logs/gateway.jsonl",
  };
  await assert.rejects(configureLogging(settings));
});
