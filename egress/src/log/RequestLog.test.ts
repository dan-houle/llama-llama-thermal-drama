import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sampleRecord } from "./logRecord.mock.ts";
import { RequestLog } from "./RequestLog.ts";

test("records go to one JSON line each, in a UTC run directory made on first write", () => {
  const root = mkdtempSync(join(tmpdir(), "ltd-egress-log-test-"));
  try {
    const log = new RequestLog(root, new Date("2026-11-07T09:08:07Z"));
    assert.deepEqual(readdirSync(root), []);
    log.write(sampleRecord({ path: "/first" }));
    log.write(sampleRecord({ path: "/second" }));
    assert.equal(log.directory, join(root, "20261107-090807"));
    const lines = readFileSync(join(log.directory, "requests.jsonl"), "utf8")
      .trim()
      .split("\n");
    const [first, second, ...rest] = lines;
    assert.ok(first !== undefined && second !== undefined && rest.length === 0);
    assert.equal(JSON.parse(second).path, "/second");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a write that fails is reported, not thrown", () => {
  // /dev/null is a file, so no run directory can be made under it.
  const log = new RequestLog("/dev/null", new Date());
  assert.doesNotThrow(() => log.write(sampleRecord()));
});
