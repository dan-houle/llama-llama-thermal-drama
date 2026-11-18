import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUpstreamRequestOptions } from './buildUpstreamRequestOptions.ts';

test('sends the body as JSON to the upstream, with only the host, key, type and length headers', () => {
  const body = { model: 'qwen3.6', messages: [{ role: 'user', content: 'é' }] };
  const json = JSON.stringify(body);
  assert.deepEqual(
    buildUpstreamRequestOptions({
      host: 'host.docker.internal',
      port: 5262,
      key: 'llama-key',
      method: 'POST',
      path: '/v1/messages',
      body,
    }),
    {
      host: 'host.docker.internal',
      port: 5262,
      method: 'POST',
      path: '/v1/messages',
      headers: {
        // The Host header names localhost whatever address the gateway connects to.
        host: 'localhost:5262',
        authorization: 'Bearer llama-key',
        'content-type': 'application/json',
        // Bytes, not characters: é is two.
        'content-length': String(json.length + 1),
      },
      body: json,
    },
  );
});
