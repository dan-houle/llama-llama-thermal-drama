import { test } from "node:test";
import assert from "node:assert/strict";
import { rewriteSystemMessagesAsUserReminders } from "./rewriteSystemMessagesAsUserReminders.ts";
import type { Message } from "./types/Message.ts";

const env = "# Environment\n - Primary working directory: /tmp/x\n";

test("turns the first request's environment entry into a user message, keeping the rest of the body", () => {
  // The shape every session's first request has: [user, system].
  const body = {
    model: "m",
    stream: true,
    messages: [
      { role: "user", content: "fix the test" },
      { role: "system", content: env },
    ],
  };
  assert.deepEqual(rewriteSystemMessagesAsUserReminders(body), {
    body: {
      model: "m",
      stream: true,
      messages: [
        { role: "user", content: "fix the test" },
        {
          role: "user",
          content: `<system-reminder>\n${env}</system-reminder>`,
        },
      ],
    },
    rewrittenIndexes: [1],
  });
});

test("returns null when there's nothing to rewrite", () => {
  const messages: Message[] = [
    { role: "user", content: "hi" },
    { role: "assistant", content: [{ type: "text", text: "hello" }] },
  ];
  assert.equal(rewriteSystemMessagesAsUserReminders({ messages }), null);
});

test("returns null unless the body's messages are all messages", () => {
  const system = { role: "system", content: "note" };
  for (const body of [
    null,
    "text",
    { model: "m" },
    { messages: "not a list" },
    { messages: [system, { content: "no role" }] },
    { messages: [system, { role: 1 }] },
    { messages: [system, null] },
    { messages: [system, "user"] },
  ]) {
    assert.equal(
      rewriteSystemMessagesAsUserReminders(body),
      null,
      JSON.stringify(body),
    );
  }
});

test("does not modify its input", () => {
  const body = { messages: [{ role: "system", content: "note" }] };
  rewriteSystemMessagesAsUserReminders(body);
  assert.deepEqual(body, { messages: [{ role: "system", content: "note" }] });
});

test("keeps each entry in place, after assistant and tool-result turns", () => {
  const messages: Message[] = [
    { role: "user", content: "go" },
    { role: "assistant", content: [{ type: "tool_use", id: "t1" }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1" }] },
    { role: "system", content: "file changed" },
    { role: "system", content: "second note" },
  ];
  const result = rewriteSystemMessagesAsUserReminders({ messages });
  assert.deepEqual(
    result?.body.messages.map((m) => m.role),
    ["user", "assistant", "user", "user", "user"],
  );
  assert.equal(
    result?.body.messages[3]?.content,
    "<system-reminder>\nfile changed\n</system-reminder>",
  );
  assert.deepEqual(result?.body.messages.slice(0, 3), messages.slice(0, 3));
  assert.deepEqual(result?.rewrittenIndexes, [3, 4]);
});

test("does not wrap a reminder twice", () => {
  const already = "<system-reminder>\nnote\n</system-reminder>";
  const result = rewriteSystemMessagesAsUserReminders({
    messages: [{ role: "system", content: already }],
  });
  assert.deepEqual(result?.body.messages, [{ role: "user", content: already }]);
  const blocks = [
    { type: "text", text: "<system-reminder>\nnote" },
    { type: "text", text: "\n</system-reminder>" },
  ];
  const rewritten = rewriteSystemMessagesAsUserReminders({
    messages: [{ role: "system", content: blocks }],
  });
  assert.deepEqual(rewritten?.body.messages[0]?.content, blocks);
});

test("wraps block content without dropping any block", () => {
  const blocks = [
    { type: "text", text: "a" },
    { type: "text", text: "b", cache_control: { type: "ephemeral" } },
  ];
  const result = rewriteSystemMessagesAsUserReminders({
    messages: [{ role: "system", content: blocks }],
  });
  assert.deepEqual(result?.body.messages[0]?.content, [
    { type: "text", text: "<system-reminder>\n" },
    ...blocks,
    { type: "text", text: "\n</system-reminder>" },
  ]);
});

test("earlier history is rewritten identically as the conversation grows", () => {
  // Request N, then request N+1 = N plus new turns. The rewritten form of N
  // must be an exact prefix of the rewritten form of N+1, or the cache would
  // miss.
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
  const rewrittenN =
    rewriteSystemMessagesAsUserReminders({ messages: requestN })?.body
      .messages ?? [];
  const rewrittenNext =
    rewriteSystemMessagesAsUserReminders({ messages: requestNext })?.body
      .messages ?? [];
  assert.equal(rewrittenN.length, requestN.length);
  assert.deepEqual(rewrittenNext.slice(0, rewrittenN.length), rewrittenN);
});

test("wraps a block whose text isn't a string, for llama-server to reject", () => {
  const odd = { role: "system", content: [{ type: "text", text: 123 }] };
  const result = rewriteSystemMessagesAsUserReminders({ messages: [odd] });
  assert.deepEqual(result?.rewrittenIndexes, [0]);
  assert.deepEqual(result?.body.messages[0]?.content, [
    { type: "text", text: "<system-reminder>\n" },
    { type: "text", text: 123 },
    { type: "text", text: "\n</system-reminder>" },
  ]);
});

test("leaves a system entry without text or block content as it is", () => {
  const odd = { role: "system", content: 42 };
  const empty = { role: "system" };
  const result = rewriteSystemMessagesAsUserReminders({
    messages: [odd, empty, { role: "system", content: "note" }],
  });
  assert.equal(result?.body.messages[0], odd);
  assert.equal(result?.body.messages[1], empty);
  assert.deepEqual(result?.rewrittenIndexes, [2]);
});
