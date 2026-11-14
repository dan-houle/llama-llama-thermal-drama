import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowlist } from './allowlist.ts';

test('every path pattern must match the whole target', () => {
  for (const [host, rules] of allowlist) {
    for (const { path } of rules) {
      assert.ok(path.source.startsWith('^') && path.source.endsWith('$'), `${host} ${path}`);
      // The g and y flags make test() start where the last match ended, and i loosens the match.
      assert.equal(path.flags, '', `${host} ${path}`);
    }
  }
});
