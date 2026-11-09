import { test } from "node:test";
import assert from "node:assert/strict";
import { errorMessage } from "./errorMessage.ts";

test("gives an Error's message", () => {
  assert.equal(errorMessage(new Error("boom")), "boom");
  assert.equal(errorMessage(new RangeError("too far")), "too far");
});

test("gives anything else as a string", () => {
  assert.equal(errorMessage("plain"), "plain");
  assert.equal(errorMessage(42), "42");
  assert.equal(errorMessage(undefined), "undefined");
});
