import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readServerKey } from "./readServerKey.ts";

const dir = mkdtempSync(join(tmpdir(), "ltd-gateway-key-test-"));

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("reads the key without surrounding whitespace", () => {
  const file = join(dir, "key");
  writeFileSync(file, "  test-key\n");
  assert.equal(readServerKey(file), "test-key");
});

test("throws when the file can't be read", () => {
  const file = join(dir, "missing");
  assert.throws(() => readServerKey(file), {
    message: /^cannot read .*missing: /,
  });
});

test("throws when the file holds no key", () => {
  const file = join(dir, "blank");
  writeFileSync(file, " \n");
  assert.throws(() => readServerKey(file), { message: `${file} is empty` });
});
