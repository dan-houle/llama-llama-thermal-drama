import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleRecord } from "./logRecord.mock.ts";
import { consoleLine } from "./consoleLine.ts";

test("a record prints as one line, with its reason", () => {
  assert.equal(
    consoleLine(sampleRecord()),
    "deny GET discord.com /x 403 (Host doesn't match the tunnel)",
  );
});

test("the console line can't carry escape codes", () => {
  const line = consoleLine(
    sampleRecord({ host: "evil\x1b]0;pwned\x07.example", path: "/\x1b[2J" }),
  );
  assert.equal(
    line,
    "deny GET evil?]0;pwned?.example /?[2J 403 (Host doesn't match the tunnel)",
  );
});
