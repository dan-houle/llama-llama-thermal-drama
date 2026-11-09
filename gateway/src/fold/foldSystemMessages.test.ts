import { test } from "node:test";
import assert from "node:assert/strict";
import { foldSystemMessages } from "./foldSystemMessages.ts";
import type { Message } from "./types/Message.ts";

const env = "# Environment\n - Primary working directory: /tmp/x\n";

test("leaves messages without system entries untouched", () => {
  const messages: Message[] = [
    { role: "user", content: "hi" },
    { role: "assistant", content: [{ type: "text", text: "hello" }] },
  ];
  const result = foldSystemMessages(messages);
  assert.deepEqual(result.messages, messages);
  assert.deepEqual(result.folded, []);
});

test("turns the first-request environment entry into a user message", () => {
  // The shape every session's first request has: [user, system].
  const messages: Message[] = [
    { role: "user", content: "fix the test" },
    { role: "system", content: env },
  ];
  const result = foldSystemMessages(messages);
  assert.deepEqual(result.messages, [
    { role: "user", content: "fix the test" },
    { role: "user", content: `<system-reminder>\n${env}</system-reminder>` },
  ]);
  assert.deepEqual(result.folded, [1]);
});

test("does not modify its input", () => {
  const messages: Message[] = [{ role: "system", content: "note" }];
  foldSystemMessages(messages);
  assert.deepEqual(messages, [{ role: "system", content: "note" }]);
});

test("keeps each entry in place, after assistant and tool-result turns", () => {
  const messages: Message[] = [
    { role: "user", content: "go" },
    { role: "assistant", content: [{ type: "tool_use", id: "t1" }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1" }] },
    { role: "system", content: "file changed" },
    { role: "system", content: "second note" },
  ];
  const result = foldSystemMessages(messages);
  assert.deepEqual(
    result.messages.map((m) => m.role),
    ["user", "assistant", "user", "user", "user"],
  );
  assert.equal(
    result.messages[3]?.content,
    "<system-reminder>\nfile changed\n</system-reminder>",
  );
  assert.deepEqual(result.messages.slice(0, 3), messages.slice(0, 3));
  assert.deepEqual(result.folded, [3, 4]);
});

test("does not wrap a reminder twice", () => {
  const already = "<system-reminder>\nnote\n</system-reminder>";
  const result = foldSystemMessages([{ role: "system", content: already }]);
  assert.equal(result.messages[0]?.content, already);
  assert.equal(result.messages[0]?.role, "user");
  const blocks = [
    { type: "text", text: "<system-reminder>\nnote" },
    { type: "text", text: "\n</system-reminder>" },
  ];
  const folded = foldSystemMessages([{ role: "system", content: blocks }]);
  assert.deepEqual(folded.messages[0]?.content, blocks);
});

test("wraps block content without dropping any block", () => {
  const blocks = [
    { type: "text", text: "a" },
    { type: "text", text: "b", cache_control: { type: "ephemeral" } },
  ];
  const result = foldSystemMessages([{ role: "system", content: blocks }]);
  assert.deepEqual(result.messages[0]?.content, [
    { type: "text", text: "<system-reminder>\n" },
    ...blocks,
    { type: "text", text: "\n</system-reminder>" },
  ]);
});

test("earlier history folds identically as the conversation grows", () => {
  // Request N, then request N+1 = N plus new turns. The folded form of N must
  // be an exact prefix of the folded form of N+1, or the cache would miss.
  const requestN: Message[] = [
    { role: "user", content: "go" },
    { role: "system", content: env },
    { role: "assistant", content: [{ type: "text", text: "ok" }] },
    { role: "system", content: "file changed" },
  ];
  const requestNext: Message[] = [
    ...requestN,
    { role: "user", content: "now this" },
    { role: "system", content: "another note" },
  ];
  const foldedN = foldSystemMessages(requestN).messages;
  const foldedNext = foldSystemMessages(requestNext).messages;
  assert.deepEqual(foldedNext.slice(0, foldedN.length), foldedN);
});

test("wraps a block whose text isn't a string, for llama-server to reject", () => {
  const odd = { role: "system", content: [{ type: "text", text: 123 }] };
  const result = foldSystemMessages([odd as unknown as Message]);
  assert.deepEqual(result.folded, [0]);
  assert.deepEqual(result.messages[0]?.content, [
    { type: "text", text: "<system-reminder>\n" },
    { type: "text", text: 123 },
    { type: "text", text: "\n</system-reminder>" },
  ]);
});

test("leaves a system entry without text or block content as it is", () => {
  const odd = { role: "system", content: 42 } as unknown as Message;
  const empty: Message = { role: "system" };
  const result = foldSystemMessages([
    { role: "user", content: "go" },
    odd,
    empty,
  ]);
  assert.equal(result.messages[1], odd);
  assert.equal(result.messages[2], empty);
  assert.deepEqual(result.folded, []);
});
