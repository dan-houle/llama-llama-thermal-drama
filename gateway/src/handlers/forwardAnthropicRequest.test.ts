import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { HTTPException } from 'hono/http-exception';
import { pino, type Logger } from 'pino';
import { messagesRequest, minimalRequest } from '../core/anthropic/anthropicRequests.mock.ts';
import { prepareUpstreamRequestBody } from '../core/anthropic/prepareUpstreamRequestBody.ts';
import type { MessageCreateParams } from '../core/anthropic/schemas/MessageCreateParams.ts';
import { buildUpstreamRequestOptions } from '../core/upstream/buildUpstreamRequestOptions.ts';
import type { UpstreamRequestOptions } from '../core/upstream/types/UpstreamRequestOptions.ts';
import type { UpstreamResult } from '../upstream/types/UpstreamResult.ts';

// llama-server's answer, sent in full.
function answered(status: number, contentType: string | undefined, text: string): UpstreamResult {
  const body = new PassThrough();
  body.end(text);
  return { result: 'answered', status, contentType, body };
}

// Answers 200 with no body unless a test says otherwise.
const sendUpstreamRequest = mock.fn<
  (request: {
    logger: Logger;
    clientLeftSignal: AbortSignal;
    options: UpstreamRequestOptions;
  }) => Promise<UpstreamResult>
>(async () => answered(200, undefined, ''));
mock.module('../upstream/sendUpstreamRequest.ts', { exports: { sendUpstreamRequest } });
// Imported after the mock, so it gets it.
const { forwardAnthropicRequest } = await import('./forwardAnthropicRequest.ts');

const logLines: Record<string, unknown>[] = [];
const logger = pino(
  { level: 'trace' },
  { write: (line: string) => logLines.push(JSON.parse(line)) },
);

const upstream = {
  upstreamPath: '/v1/messages',
  upstreamHost: 'llama.internal',
  upstreamPort: 5262,
  upstreamKey: 'llama-key',
};
const clientLeftSignal = new AbortController().signal;

function forward(body: object, rewriteSystemMessages = true): Promise<Response> {
  return forwardAnthropicRequest({
    body: body as MessageCreateParams,
    logger,
    clientLeftSignal,
    ...upstream,
    rewriteSystemMessages,
  });
}

function loggedWith(msg: string): Record<string, unknown>[] {
  return logLines.filter((line) => line['msg'] === msg);
}

beforeEach(() => {
  sendUpstreamRequest.mock.resetCalls();
  sendUpstreamRequest.mock.restore();
  logLines.length = 0;
});

test("sends the prepared body to llama-server's route at upstreamPath, with the logger and the client-left signal", async () => {
  await forward(messagesRequest);
  const { upstreamRequestBody } = prepareUpstreamRequestBody({
    body: messagesRequest as MessageCreateParams,
    rewriteSystemMessages: true,
  });
  const sent = sendUpstreamRequest.mock.calls[0]?.arguments[0];
  assert.deepEqual(
    sent?.options,
    buildUpstreamRequestOptions({
      host: 'llama.internal',
      port: 5262,
      key: 'llama-key',
      method: 'POST',
      path: '/v1/messages',
      body: upstreamRequestBody,
    }),
  );
  // The same objects, which deepEqual can't tell from others like them.
  assert.equal(sent?.logger, logger);
  assert.equal(sent?.clientLeftSignal, clientLeftSignal);
});

test('logs the upstream request at debug with counts and no body', async () => {
  await forward(messagesRequest);
  const [line] = loggedWith('upstream request');
  const sentBody = sendUpstreamRequest.mock.calls[0]?.arguments[0].options.body ?? '';
  // pino's numbers: 20 is debug.
  assert.deepEqual(
    { ...line, time: undefined, pid: undefined, hostname: undefined },
    {
      level: 20,
      path: '/v1/messages',
      bytes: Buffer.byteLength(sentBody),
      model: 'qwen3.6',
      messages: 4,
      rewrittenMessages: 1,
      msg: 'upstream request',
      time: undefined,
      pid: undefined,
      hostname: undefined,
    },
  );
});

test('logs the body sent upstream at trace only when it rewrote system messages', async () => {
  await forward(minimalRequest);
  await forward(messagesRequest, false);
  assert.deepEqual(loggedWith('upstream request body'), []);

  await forward(messagesRequest);
  const { upstreamRequestBody } = prepareUpstreamRequestBody({
    body: messagesRequest as MessageCreateParams,
    rewriteSystemMessages: true,
  });
  assert.deepEqual(
    loggedWith('upstream request body').map((line) => [
      line['level'],
      line['rewrittenMessages'],
      line['upstreamRequestBody'],
    ]),
    // pino's numbers: 10 is trace.
    [[10, 1, upstreamRequestBody]],
  );
});

test("answers with llama-server's status and body, errors included, and only its content type", async () => {
  sendUpstreamRequest.mock.mockImplementationOnce(async () =>
    answered(500, 'application/json', '{"error":{"message":"llama failed"}}'),
  );
  const response = await forward(minimalRequest);
  assert.equal(response.status, 500);
  assert.deepEqual([...response.headers.keys()], ['content-type']);
  assert.equal(response.headers.get('content-type'), 'application/json');
  assert.deepEqual(await response.json(), { error: { message: 'llama failed' } });
});

test("answers with no headers when llama-server's response has no content type", async () => {
  sendUpstreamRequest.mock.mockImplementationOnce(async () => answered(200, undefined, 'counted'));
  const response = await forward(minimalRequest);
  assert.deepEqual([...response.headers.keys()], []);
  assert.equal(await response.text(), 'counted');
});

test("answers 502 when llama-server refuses the gateway's request, or it fails", async () => {
  const error = new Error('connect ECONNREFUSED 127.0.0.1:5262');
  const cases: [UpstreamResult, string, unknown][] = [
    [
      { result: 'refused', status: 401 },
      "upstream refused the gateway's request with 401",
      undefined,
    ],
    [{ result: 'failed', error }, "upstream didn't answer the gateway's request", error],
  ];
  for (const [result, message, cause] of cases) {
    sendUpstreamRequest.mock.mockImplementationOnce(async () => result);
    await assert.rejects(
      forward(minimalRequest),
      (thrown) =>
        thrown instanceof HTTPException &&
        thrown.status === 502 &&
        thrown.message === message &&
        thrown.cause === cause,
      result.result,
    );
  }
});

test('answers 499 when the client has left', async () => {
  sendUpstreamRequest.mock.mockImplementationOnce(async () => ({ result: 'aborted' }));
  assert.equal((await forward(minimalRequest)).status, 499);
});
