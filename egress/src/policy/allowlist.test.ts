import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowlist } from './allowlist.ts';

test('every path pattern must match the whole target', () => {
  for (const [host, rules] of allowlist) {
    for (const { pathPattern } of rules) {
      assert.ok(
        pathPattern.source.startsWith('^') && pathPattern.source.endsWith('$'),
        `${host} ${pathPattern}`,
      );
      // The g and y flags make test() start where the last match ended, and i loosens the match.
      assert.equal(pathPattern.flags, '', `${host} ${pathPattern}`);
    }
  }
});
