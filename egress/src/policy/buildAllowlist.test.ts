import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAllowlist } from './buildAllowlist.ts';

test("gives each host every rule that lists it, in the file's order", () => {
  const allowlist = buildAllowlist({
    rules: [
      { hosts: ['a.example.com', 'b.example.com'], methods: ['GET', 'HEAD'], pathPattern: '/.*' },
      { hosts: ['b.example.com'], methods: ['POST'], pathPattern: '/upload' },
    ],
  });

  assert.deepEqual(
    allowlist,
    new Map([
      ['a.example.com', [{ methods: ['GET', 'HEAD'], pathPattern: /^(?:\/.*)$/ }]],
      [
        'b.example.com',
        [
          { methods: ['GET', 'HEAD'], pathPattern: /^(?:\/.*)$/ },
          { methods: ['POST'], pathPattern: /^(?:\/upload)$/ },
        ],
      ],
    ]),
  );
});

test('anchors each pattern, so it must match the whole target even with a | in it', () => {
  const allowlist = buildAllowlist({
    rules: [{ hosts: ['docs.example.com'], methods: ['GET'], pathPattern: '/a|/b' }],
  });
  const [rule] = allowlist.get('docs.example.com') ?? [];
  assert.ok(rule);

  for (const requestTarget of ['/a', '/b']) {
    assert.equal(rule.pathPattern.test(requestTarget), true, requestTarget);
  }
  for (const requestTarget of ['/ab', '/x/b', '/a?x=1', '/a/']) {
    assert.equal(rule.pathPattern.test(requestTarget), false, requestTarget);
  }
});
