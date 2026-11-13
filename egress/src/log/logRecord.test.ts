import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headersForLog } from './logRecord.ts';

test('logged headers keep order and duplicates but not credentials', () => {
  assert.deepEqual(
    headersForLog([
      'Host',
      'registry.npmjs.org',
      'Authorization',
      'Bearer secret',
      'cookie',
      'session=secret',
      'X-API-Key',
      'secret',
      'Host',
      'discord.com',
    ]),
    [
      ['Host', 'registry.npmjs.org'],
      ['Authorization', '<redacted>'],
      ['cookie', '<redacted>'],
      ['X-API-Key', '<redacted>'],
      ['Host', 'discord.com'],
    ],
  );
});
