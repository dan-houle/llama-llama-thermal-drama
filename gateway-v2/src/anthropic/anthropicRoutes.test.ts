import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import {
  countTokensRequest,
  countToolsRequest,
  messagesRequest,
  tool,
} from './anthropicRequests.mock.ts';
import { defaults } from '../config/defaults.ts';
import { LlamaServer } from '../upstream/LlamaServer.mock.ts';
import { anthropicRoutes } from './anthropicRoutes.ts';

// Echoes each body back, so an accepted request's response is what
// llama-server received.
const llama = new LlamaServer();
before(() => llama.start());
after(() => llama.stop());

// The routes alone on a bare app, without buildApp's prefix and host check,
// fresh for each test.
let app: FastifyInstance;
// Everything the app logs, parsed.
const logLines: Record<string, unknown>[] = [];

function buildRoutesApp(rewriteSystemMessages: boolean): FastifyInstance {
  const routesApp = Fastify({
    logger: {
      level: 'trace',
      stream: { write: (line: string) => logLines.push(JSON.parse(line)) },
    },
  });

  routesApp.decorate('config', {
    ...defaults,
    GATEWAY_CLIENT_TOKEN: 'client-token',
    UPSTREAM_HOST: '127.0.0.1',
    UPSTREAM_PORT: llama.port,
    UPSTREAM_KEY: 'llama-key',
    GATEWAY_REWRITE_SYSTEM_MESSAGES: rewriteSystemMessages,
  });
  routesApp.register(anthropicRoutes);
  return routesApp;
}

beforeEach(() => {
  llama.requests.length = 0;
  logLines.length = 0;
  app = buildRoutesApp(true);
});

function loggedWith(msg: string): Record<string, unknown>[] {
  return logLines.filter((line) => line['msg'] === msg);
}

const auth = { authorization: 'Bearer client-token' };

afterEach(() => app.close());

const minimalRequest = {
  model: 'qwen3.6',
  max_tokens: 1024,
  messages: [{ role: 'user', content: 'Hello' }],
};

const image = {
  type: 'image',
  source: { type: 'base64', media_type: 'image/png', data: 'aGk=' },
};

function withMessage(base: object, message: object): object {
  return { ...base, messages: [message] };
}

async function post(url: string, payload: object): Promise<LightMyRequestResponse> {
  return await app.inject({
    method: 'POST',
    url,
    headers: { ...auth, 'anthropic-version': '2023-06-01' },
    payload,
  });
}

async function assertAccepted(path: string, payload: object): Promise<void> {
  const response = await post(path, payload);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), payload);
}

async function assertAllAccepted(path: string, cases: [string, object][]): Promise<void> {
  await assertStatusForEach(path, 200, cases);
}

async function assertRefused(path: string, cases: [string, object][]): Promise<void> {
  await assertStatusForEach(path, 400, cases);
}

// Sends every case before failing, so one failure doesn't hide the rest.
async function assertStatusForEach(
  path: string,
  status: number,
  cases: [string, object][],
): Promise<void> {
  const unexpected: string[] = [];
  for (const [label, payload] of cases) {
    const response = await post(path, payload);
    if (response.statusCode !== status) {
      unexpected.push(`${label}: ${response.statusCode}`);
    }
  }
  assert.deepEqual(unexpected, []);
}

test("forwards each route to llama-server's path, without the query, with llama-server's key", async () => {
  await post('/v1/messages?beta=true', messagesRequest);
  await post('/v1/messages/count_tokens?beta=true', countTokensRequest);
  assert.deepEqual(
    llama.requests.map((request) => [request.url, request.headers.authorization]),
    [
      ['/v1/messages', 'Bearer llama-key'],
      ['/v1/messages/count_tokens', 'Bearer llama-key'],
    ],
  );
});

test("forwards a Messages request shaped like Claude Code's with only its system message changed, to a user one", async () => {
  const response = await post('/v1/messages?beta=true', messagesRequest);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), {
    ...messagesRequest,
    messages: messagesRequest.messages.map((message) =>
      message.role === 'system' ? { ...message, role: 'user' } : message,
    ),
  });
});

test('rewrites a system message on count_tokens too', async () => {
  const response = await post(
    '/v1/messages/count_tokens',
    withMessage(countTokensRequest, { role: 'system', content: 'Hi' }),
  );
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(
    response.json(),
    withMessage(countTokensRequest, {
      role: 'user',
      content: '<system-reminder>\nHi\n</system-reminder>',
    }),
  );
});

test('forwards system messages unchanged when the rewrite is off', async () => {
  await app.close();
  app = buildRoutesApp(false);
  await assertAccepted('/v1/messages?beta=true', messagesRequest);
  await assertAccepted(
    '/v1/messages/count_tokens',
    withMessage(countTokensRequest, { role: 'system', content: 'Hi' }),
  );
});

test("logs Claude Code's identifying headers at debug, including for a refused token, without credentials", async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/messages',
    headers: {
      authorization: 'Bearer wrong-token',
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'claude-code-20250219',
      'user-agent': 'claude-cli/2.1.316 (external, cli)',
      'x-claude-code-session-id': 'session-1',
      'x-claude-code-prompt-id': 'prompt-1',
      'x-claude-code-request-class': 'main',
      'x-stainless-retry-count': '0',
    },
    payload: minimalRequest,
  });
  assert.equal(response.statusCode, 401);
  const lines = loggedWith('client request');
  assert.equal(lines.length, 1);
  const { level, sessionId, promptId, requestClass, retryCount } = lines[0] ?? {};
  // pino's numbers: 20 is debug.
  assert.deepEqual(
    { level, sessionId, promptId, requestClass, retryCount },
    {
      level: 20,
      sessionId: 'session-1',
      promptId: 'prompt-1',
      requestClass: 'main',
      retryCount: '0',
    },
  );
  assert.equal(lines[0]?.['userAgent'], 'claude-cli/2.1.316 (external, cli)');
  assert.equal(lines[0]?.['anthropicBeta'], 'claude-code-20250219');
  assert.equal(lines[0]?.['hasAuthorization'], true);
  assert.equal(lines[0]?.['hasXApiKey'], false);
  assert.doesNotMatch(JSON.stringify(logLines), /wrong-token/);
});

test("logs the client's body at trace, including one the schema refuses", async () => {
  const refused = { ...minimalRequest, extra: 1 };
  await post('/v1/messages', messagesRequest);
  await post('/v1/messages', refused);
  const lines = loggedWith('client request body');
  assert.deepEqual(
    lines.map((line) => line['clientRequestBody']),
    [messagesRequest, refused],
  );
  // pino's numbers: 10 is trace.
  assert.deepEqual(
    lines.map((line) => line['level']),
    [10, 10],
  );
});

test('logs the body sent upstream at trace only when it rewrote system messages, on both routes', async () => {
  await post('/v1/messages', minimalRequest);
  assert.deepEqual(loggedWith('upstream request body'), []);

  const messages = await post('/v1/messages', messagesRequest);
  const countTokens = await post(
    '/v1/messages/count_tokens',
    withMessage(countTokensRequest, { role: 'system', content: 'Hi' }),
  );
  // llama-server echoes what it received.
  const lines = loggedWith('upstream request body');
  assert.deepEqual(
    lines.map((line) => [line['rewrittenMessages'], line['upstreamRequestBody']]),
    [
      [1, messages.json()],
      [1, countTokens.json()],
    ],
  );
  assert.deepEqual(
    lines.map((line) => line['level']),
    [10, 10],
  );
});

test('logs each upstream request at debug with counts and no body, on both routes', async () => {
  await post('/v1/messages', messagesRequest);
  await post('/v1/messages/count_tokens', countTokensRequest);
  const lines = loggedWith('upstream request');
  assert.deepEqual(
    lines.map(({ level, path, bytes, model, messages, rewrittenMessages }) => ({
      level,
      path,
      bytes,
      model,
      messages,
      rewrittenMessages,
    })),
    [
      {
        level: 20,
        path: '/v1/messages',
        bytes: Buffer.byteLength(llama.requests[0]?.body ?? ''),
        model: 'qwen3.6',
        messages: 4,
        rewrittenMessages: 1,
      },
      {
        level: 20,
        path: '/v1/messages/count_tokens',
        bytes: Buffer.byteLength(llama.requests[1]?.body ?? ''),
        model: 'qwen3.6',
        messages: 1,
        rewrittenMessages: 0,
      },
    ],
  );
  // pino's own fields and the counts, so no body or headers.
  for (const line of lines) {
    assert.deepEqual(Object.keys(line).sort(), [
      'bytes',
      'hostname',
      'level',
      'messages',
      'model',
      'msg',
      'path',
      'pid',
      'reqId',
      'rewrittenMessages',
      'time',
    ]);
  }
});

test('counts no rewritten messages when the rewrite is off', async () => {
  await app.close();
  app = buildRoutesApp(false);
  await post('/v1/messages', messagesRequest);
  assert.deepEqual(
    loggedWith('upstream request').map((line) => line['rewrittenMessages']),
    [0],
  );
  assert.deepEqual(loggedWith('upstream request body'), []);
});

test("accepts on Messages documented forms Claude Code doesn't send today", async () => {
  await assertAllAccepted('/v1/messages', [
    [
      'a cache_control ttl',
      withMessage(minimalRequest, {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Hi',
            cache_control: { type: 'ephemeral', ttl: '1h' },
          },
        ],
      }),
    ],
    ['system as a string', { ...minimalRequest, system: 'Be brief.' }],
    [
      'assistant content as a string',
      withMessage(minimalRequest, { role: 'assistant', content: 'Hi' }),
    ],
    [
      'tool_result content as blocks',
      withMessage(minimalRequest, {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_1',
            content: [{ type: 'text', text: 'x' }],
          },
        ],
      }),
    ],
    [
      'a system message as blocks',
      withMessage(minimalRequest, {
        role: 'system',
        content: [{ type: 'text', text: 'x' }],
      }),
    ],
    [
      'a tool with cache_control',
      {
        ...minimalRequest,
        tools: [{ ...tool, cache_control: { type: 'ephemeral' } }],
      },
    ],
    [
      "an input_schema keyword Claude Code doesn't use",
      {
        ...minimalRequest,
        tools: [{ ...tool, input_schema: { ...tool.input_schema, $defs: {} } }],
      },
    ],
  ]);
});

test('refuses on Messages documented fields and blocks the gateway leaves out', async () => {
  await assertRefused('/v1/messages', [
    ['an image', withMessage(minimalRequest, { role: 'user', content: [image] })],
    [
      'citations',
      withMessage(minimalRequest, {
        role: 'user',
        content: [{ type: 'text', text: 'Hi', citations: [] }],
      }),
    ],
    [
      'a null cache_control',
      withMessage(minimalRequest, {
        role: 'user',
        content: [{ type: 'text', text: 'Hi', cache_control: null }],
      }),
    ],
    ['tool_choice', { ...minimalRequest, tool_choice: { type: 'auto' } }],
  ]);
});

test("refuses on Messages fields the API doesn't document", async () => {
  await assertRefused('/v1/messages', [
    ['a top-level field', { ...minimalRequest, extra: 1 }],
    ['a field only the beta API has', { ...minimalRequest, context_management: { edits: [] } }],
    [
      'a field in a text block',
      withMessage(minimalRequest, {
        role: 'user',
        content: [{ type: 'text', text: 'Hi', extra: 1 }],
      }),
    ],
    ['a field in metadata', { ...minimalRequest, metadata: { user_id: 'u', extra: 1 } }],
    [
      'a field in a message',
      withMessage(minimalRequest, { role: 'user', content: 'Hi', extra: 1 }),
    ],
    [
      'a field in a tool_use caller',
      withMessage(minimalRequest, {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'toolu_1',
            name: 'Read',
            input: {},
            caller: { type: 'direct', tool_id: 'x' },
          },
        ],
      }),
    ],
    ['an unknown role', withMessage(minimalRequest, { role: 'tool', content: 'x' })],
  ]);
});

test("refuses on Messages values outside the API's types and limits", async () => {
  await assertRefused('/v1/messages', [
    ['no max_tokens', { model: 'qwen3.6', messages: minimalRequest.messages }],
    ['no model', { max_tokens: 1024, messages: minimalRequest.messages }],
    ['max_tokens below 0', { ...minimalRequest, max_tokens: -1 }],
    ['max_tokens as a string', { ...minimalRequest, max_tokens: '1024' }],
    ['content not text or blocks', withMessage(minimalRequest, { role: 'user', content: 1 })],
    [
      'an empty text block',
      withMessage(minimalRequest, {
        role: 'user',
        content: [{ type: 'text', text: '' }],
      }),
    ],
    ['a tool name with a space', { ...minimalRequest, tools: [{ ...tool, name: 'Read file' }] }],
    [
      'an input_schema not of type object',
      {
        ...minimalRequest,
        tools: [{ ...tool, input_schema: { type: 'string' } }],
      },
    ],
  ]);
});

test("forwards count_tokens requests shaped like Claude Code's unchanged", async () => {
  await assertAccepted('/v1/messages/count_tokens?beta=true', countTokensRequest);
  await assertAccepted('/v1/messages/count_tokens?beta=true', countToolsRequest);
});

test("accepts on count_tokens documented forms Claude Code doesn't send today", async () => {
  await assertAllAccepted('/v1/messages/count_tokens', [
    [
      'content as blocks',
      withMessage(countTokensRequest, {
        role: 'user',
        content: [{ type: 'text', text: 'Hi' }],
      }),
    ],
    ['an assistant message', withMessage(countTokensRequest, { role: 'assistant', content: 'Hi' })],
    ['a system message', withMessage(countTokensRequest, { role: 'system', content: 'Hi' })],
    ['system', { ...countTokensRequest, system: 'Be brief.' }],
  ]);
});

test("refuses on count_tokens what the gateway leaves out, or the API doesn't allow", async () => {
  await assertRefused('/v1/messages/count_tokens', [
    ['an image', withMessage(countTokensRequest, { role: 'user', content: [image] })],
    ['max_tokens', { ...countTokensRequest, max_tokens: 1024 }],
    ['stream', { ...countTokensRequest, stream: true }],
    ['a top-level field', { ...countTokensRequest, extra: 1 }],
    ['no model', { messages: countTokensRequest.messages }],
  ]);
});

test('refuses a query other than beta=true', async () => {
  for (const path of [
    '/v1/messages?x=1',
    '/v1/messages?beta=false',
    '/v1/messages?beta=true&beta=true',
    '/v1/messages/count_tokens?x=1',
  ]) {
    const payload = path.includes('count_tokens') ? countTokensRequest : minimalRequest;
    const response = await post(path, payload);
    assert.equal(response.statusCode, 400, path);
  }
});

const routes: [string, object][] = [
  ['/v1/messages', minimalRequest],
  ['/v1/messages/count_tokens', countTokensRequest],
];

test("refuses a missing or different anthropic-version, an unknown request class, or a retry count that isn't a number", async () => {
  for (const [url, payload] of routes) {
    for (const headers of [
      {},
      { 'anthropic-version': '2026-10-21' },
      {
        'anthropic-version': '2023-06-01',
        'x-claude-code-request-class': 'background',
      },
      { 'anthropic-version': '2023-06-01', 'x-stainless-retry-count': 'one' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url,
        headers: { ...auth, ...headers },
        payload,
      });
      assert.equal(response.statusCode, 400, `${url} ${JSON.stringify(headers)}`);
    }
  }
});

test('accepts both request classes', async () => {
  for (const [url, payload] of routes) {
    for (const requestClass of ['main', 'auxiliary']) {
      const response = await app.inject({
        method: 'POST',
        url,
        headers: {
          ...auth,
          'anthropic-version': '2023-06-01',
          'x-claude-code-request-class': requestClass,
        },
        payload,
      });
      assert.equal(response.statusCode, 200, `${url} ${requestClass}`);
    }
  }
});

test("accepts headers it doesn't read, such as Claude Code's telemetry", async () => {
  for (const [url, payload] of routes) {
    const response = await app.inject({
      method: 'POST',
      url,
      headers: {
        ...auth,
        'Anthropic-Version': '2023-06-01',
        'x-stainless-os': 'Linux',
        'x-stainless-package-version': '0.128.0',
        'x-app': 'cli',
      },
      payload,
    });
    assert.equal(response.statusCode, 200, `${url} ${response.body}`);
  }
});
