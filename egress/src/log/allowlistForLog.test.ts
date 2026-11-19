import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowlistForLog } from './allowlistForLog.ts';

test('gives each host its rules, with each pattern as its source', () => {
  const allowlist = new Map([
    ['a.example.com', [{ methods: ['GET', 'HEAD'], pathPattern: /^(?:\/.*)$/ }]],
    [
      'b.example.com',
      [
        { methods: ['GET'], pathPattern: /^(?:\/refs\?service=x)$/ },
        { methods: ['POST'], pathPattern: /^(?:\/upload)$/ },
      ],
    ],
  ]);

  const logged = allowlistForLog(allowlist);

  assert.deepEqual(logged, {
    'a.example.com': [{ methods: ['GET', 'HEAD'], pathPattern: '^(?:\\/.*)$' }],
    'b.example.com': [
      { methods: ['GET'], pathPattern: '^(?:\\/refs\\?service=x)$' },
      { methods: ['POST'], pathPattern: '^(?:\\/upload)$' },
    ],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(logged)), logged);
});
