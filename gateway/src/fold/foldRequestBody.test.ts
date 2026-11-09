// Which requests are folded, and how the body is put back together.
// foldSystemMessages.test.ts covers how the messages themselves fold.
import { test } from "node:test";
import assert from "node:assert/strict";
import { foldRequestBody } from "./foldRequestBody.ts";
import { foldSystemMessages } from "./foldSystemMessages.ts";

const user = { role: "user", content: "go" };
const system = { role: "system", content: "note" };
const body = { model: "m", stream: true, messages: [user, system] };

test("folds a Messages request and keeps the rest of its body", () => {
  const expected = foldSystemMessages([user, system]);
  for (const path of [
    "/v1/messages",
    "/v1/messages?beta=true",
    "/v1/messages/count_tokens?beta=true",
  ]) {
    assert.deepEqual(
      foldRequestBody("POST", path, body),
      {
        body: { model: "m", stream: true, messages: expected.messages },
        folded: expected.folded,
      },
      path,
    );
  }
});

test("leaves other methods and paths alone", () => {
  assert.equal(foldRequestBody("GET", "/v1/messages", body), null);
  assert.equal(foldRequestBody("POST", "/v1/chat/completions", body), null);
});

test("leaves a body alone unless its messages are all messages", () => {
  for (const other of [
    null,
    "text",
    { model: "m" },
    { messages: "not a list" },
    { messages: [system, { content: "no role" }] },
  ]) {
    assert.equal(
      foldRequestBody("POST", "/v1/messages", other),
      null,
      JSON.stringify(other),
    );
  }
});

test("returns null when there's nothing to fold", () => {
  const unfolded = { messages: [user] };
  assert.equal(foldRequestBody("POST", "/v1/messages", unfolded), null);
});
