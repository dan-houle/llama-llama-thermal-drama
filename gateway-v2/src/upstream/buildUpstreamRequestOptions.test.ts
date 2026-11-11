import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUpstreamRequestOptions } from './buildUpstreamRequestOptions.ts';

test('sends the body as JSON to the upstream, with only the key, type and length headers', () => {
  const body = { model: 'qwen3.6', messages: [{ role: 'user', content: 'é' }] };
  const json = JSON.stringify(body);
  assert.deepEqual(
    buildUpstreamRequestOptions({
      host: '127.0.0.1',
      port: 9931,
      key: 'llama-key',
      method: 'POST',
      path: '/v1/messages',
      body,
    }),
    {
      host: '127.0.0.1',
      port: 9931,
      method: 'POST',
      path: '/v1/messages',
      headers: {
        authorization: 'Bearer llama-key',
        'content-type': 'application/json',
        // Bytes, not characters: é is two.
        'content-length': String(json.length + 1),
      },
      body: json,
    },
  );
});
