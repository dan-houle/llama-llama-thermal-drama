import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MessageParam } from './schemas/MessageParam.ts';
import { rewriteAnthropicSystemMessages } from './rewriteAnthropicSystemMessages.ts';

const env = '# Environment\n - Primary working directory: /tmp/x\n';

test("turns the first request's environment entry into a user message", () => {
  // The shape every session's first request has: [user, system].
  assert.deepEqual(
    rewriteAnthropicSystemMessages([
      { role: 'user', content: 'fix the test' },
      { role: 'system', content: env },
    ]),
    [
      { role: 'user', content: 'fix the test' },
      { role: 'user', content: `<system-reminder>\n${env}</system-reminder>` },
    ],
  );
});

test('does not modify its input', () => {
  const messages: MessageParam[] = [{ role: 'system', content: 'note' }];
  rewriteAnthropicSystemMessages(messages);
  assert.deepEqual(messages, [{ role: 'system', content: 'note' }]);
});

test('keeps each entry in place, after assistant and tool-result turns', () => {
  const messages: MessageParam[] = [
    { role: 'user', content: 'go' },
    {
      role: 'assistant',
      content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }],
    },
    {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x' }],
    },
    { role: 'system', content: 'file changed' },
    { role: 'system', content: 'second note' },
  ];
  const rewritten = rewriteAnthropicSystemMessages(messages);
  assert.deepEqual(
    rewritten.map((message) => message.role),
    ['user', 'assistant', 'user', 'user', 'user'],
  );
  assert.equal(rewritten[3]?.content, '<system-reminder>\nfile changed\n</system-reminder>');
  assert.deepEqual(rewritten.slice(0, 3), messages.slice(0, 3));
});

test('does not wrap a reminder twice, even after leading whitespace', () => {
  for (const before of ['', '\n']) {
    const already = `${before}<system-reminder>\nnote\n</system-reminder>`;
    assert.deepEqual(rewriteAnthropicSystemMessages([{ role: 'system', content: already }]), [
      { role: 'user', content: already },
    ]);
    const blocks = [
      { type: 'text', text: `${before}<system-reminder>\nnote` },
      { type: 'text', text: '\n</system-reminder>' },
    ] as const;
    assert.deepEqual(rewriteAnthropicSystemMessages([{ role: 'system', content: [...blocks] }]), [
      { role: 'user', content: blocks },
    ]);
  }
});

test('wraps block content without dropping any block', () => {
  const blocks = [
    { type: 'text', text: 'a' },
    { type: 'text', text: 'b', cache_control: { type: 'ephemeral' } },
  ] as const;
  const rewritten = rewriteAnthropicSystemMessages([{ role: 'system', content: [...blocks] }]);
  assert.deepEqual(rewritten[0]?.content, [
    { type: 'text', text: '<system-reminder>\n' },
    ...blocks,
    { type: 'text', text: '\n</system-reminder>' },
  ]);
});

test('earlier history is rewritten identically as the conversation grows', () => {
  // Request N, then request N+1 = N plus new turns. The rewritten form of N must be an exact prefix
  // of the rewritten form of N+1, or the cache would miss.
  const requestN: MessageParam[] = [
    { role: 'user', content: 'go' },
    { role: 'system', content: env },
    { role: 'assistant', content: [{ type: 'text', text: 'ok' }] },
    { role: 'system', content: 'file changed' },
  ];
  const requestNext: MessageParam[] = [
    ...requestN,
    { role: 'user', content: 'now this' },
    { role: 'system', content: 'another note' },
  ];
  const rewrittenN = rewriteAnthropicSystemMessages(requestN);
  const rewrittenNext = rewriteAnthropicSystemMessages(requestNext);
  assert.deepEqual(rewrittenNext.slice(0, rewrittenN.length), rewrittenN);
});
