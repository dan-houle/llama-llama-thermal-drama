import { test } from "node:test";
import assert from "node:assert/strict";
import { isMessage } from "./isMessage.ts";

test("accepts only objects with a string role", () => {
  assert.equal(isMessage({ role: "user", content: "hi" }), true);
  assert.equal(isMessage({ role: "system" }), true);
  for (const bad of [
    null,
    undefined,
    "user",
    1,
    [],
    { content: "x" },
    { role: 1 },
  ]) {
    assert.equal(isMessage(bad), false, `accepted ${JSON.stringify(bad)}`);
  }
});
