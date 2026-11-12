import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { PassThrough } from 'node:stream';
import { countTokensRequest, messagesRequest } from './anthropic/anthropicRequests.mock.ts';
import { defaults } from './config/defaults.ts';
import type { UpstreamRequestOptions } from './upstream/types/UpstreamRequestOptions.ts';

// llama-server answers each request with an empty JSON body, unless a test says otherwise.
const requestUpstream = mock.fn<
  (options: UpstreamRequestOptions, signal: AbortSignal) => Promise<IncomingMessage>
>(async () => upstreamResponse(200));
mock.module('./upstream/requestUpstream.ts', { exports: { requestUpstream } });
// Imported after the mock, so the app gets it.
const { buildApp } = await import('./buildApp.ts');

// A response llama-server has sent in full, with the fields sendUpstreamRequest reads.
function upstreamResponse(statusCode: number): IncomingMessage {
  const upstream = Object.assign(new PassThrough(), {
    statusCode,
    headers: { 'content-type': 'application/json' },
    complete: true,
  });
  upstream.end('{}');
  return upstream as unknown as IncomingMessage;
}

const app = buildApp({ ...defaults, UPSTREAM_API_KEY: 'llama-key' });
after(() => app.close());

const auth = { authorization: `Bearer ${defaults.GATEWAY_CLIENT_TOKEN}` };
const version = { 'anthropic-version': '2023-06-01' };
const messagesUrl = '/anthropic/v1/messages';
const countTokensUrl = '/anthropic/v1/messages/count_tokens';

test('answers 413 to a body over GATEWAY_MAX_BODY_MB', async (t) => {
  const smallApp = buildApp({ ...defaults, GATEWAY_MAX_BODY_MB: 1, UPSTREAM_API_KEY: 'llama-key' });
  t.after(() => smallApp.close());
  const response = await smallApp.inject({
    method: 'POST',
    url: messagesUrl,
    headers: { ...auth, ...version, 'content-type': 'application/json' },
    payload: JSON.stringify({ text: 'x'.repeat(1024 * 1024) }),
  });
  assert.equal(response.statusCode, 413);
});

test('answers a preflight 404, without CORS headers', async () => {
  const response = await app.inject({
    method: 'OPTIONS',
    url: messagesUrl,
    headers: {
      origin: 'https://evil.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization,anthropic-version,content-type',
    },
  });
  assert.equal(response.statusCode, 404);
  assert.deepEqual(
    Object.keys(response.headers).filter((name) => name.startsWith('access-control-')),
    [],
  );
});

// Fastify checks the content type before it reads the body, so a check that comes first refuses a
// request without reading its body.
test('checks the host, then the token, before the content type', async () => {
  const cases: [Record<string, string>, number][] = [
    [{ host: 'evil.example', 'content-type': 'text/plain' }, 404],
    [{ 'content-type': 'text/plain' }, 401],
    // A web page can send text/plain cross-origin without a preflight.
    [{ ...auth, 'content-type': 'text/plain' }, 415],
  ];
  for (const [headers, status] of cases) {
    const response = await app.inject({
      method: 'POST',
      url: messagesUrl,
      headers: { ...version, ...headers },
      payload: '{}',
    });
    assert.equal(response.statusCode, status, JSON.stringify(headers));
  }
});

test("never logs llama-server's key, even at trace", async (t) => {
  const key = 'llama-key-never-logged';
  const lines: string[] = [];
  const tracedApp = buildApp(
    { ...defaults, UPSTREAM_API_KEY: key },
    { logger: { level: 'trace', stream: { write: (line: string) => lines.push(line) } } },
  );
  t.after(() => tracedApp.close());
  const headers = { ...auth, ...version };

  // A rewritten body, logged whole at trace; count_tokens; the key sent as the client's token and
  // as x-api-key; and llama-server refusing the key.
  await tracedApp.inject({ method: 'POST', url: messagesUrl, headers, payload: messagesRequest });
  const sent = requestUpstream.mock.calls.at(-1)?.arguments[0];
  assert.equal(sent?.headers['authorization'], `Bearer ${key}`);
  await tracedApp.inject({
    method: 'POST',
    url: countTokensUrl,
    headers,
    payload: countTokensRequest,
  });
  await tracedApp.inject({
    method: 'POST',
    url: messagesUrl,
    headers: { ...headers, authorization: `Bearer ${key}`, 'x-api-key': key },
    payload: messagesRequest,
  });
  requestUpstream.mock.mockImplementationOnce(async () => upstreamResponse(401));
  const refused = await tracedApp.inject({
    method: 'POST',
    url: messagesUrl,
    headers,
    payload: messagesRequest,
  });
  assert.equal(refused.statusCode, 502);

  assert.ok(lines.some((line) => line.includes('"upstream request body"')));
  assert.equal(lines.filter((line) => line.includes(key)).length, 0);
});
