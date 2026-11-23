import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from './defaults.ts';
import { resolveConfig } from './resolveConfig.ts';

// The one variable without a default.
const required = { UPSTREAM_API_KEY: 'llama-key' };

test('uses the defaults for what is unset, and ignores other variables', () => {
  assert.deepEqual(resolveConfig({ ...required, PATH: '/usr/bin', HOME: '/home/x' }), {
    ...defaults,
    ...required,
  });
});

test('reads each variable', () => {
  assert.deepEqual(
    resolveConfig({
      GATEWAY_HOST: '0.0.0.0',
      GATEWAY_PORT: '5000',
      GATEWAY_CLIENT_TOKEN: 'client-token',
      UPSTREAM_HOST: 'llama.internal',
      UPSTREAM_PORT: '65535',
      UPSTREAM_API_KEY: 'llama-key',
      GATEWAY_MAX_BODY_MB: '100',
      GATEWAY_REWRITE_SYSTEM_MESSAGES: '0',
      GATEWAY_LOG_LEVEL: 'warn',
      GATEWAY_LOG_FILE: '/var/log/gateway.jsonl',
    }),
    {
      GATEWAY_HOST: '0.0.0.0',
      GATEWAY_PORT: 5000,
      GATEWAY_CLIENT_TOKEN: 'client-token',
      UPSTREAM_HOST: 'llama.internal',
      UPSTREAM_PORT: 65535,
      UPSTREAM_API_KEY: 'llama-key',
      GATEWAY_MAX_BODY_MB: 100,
      GATEWAY_REWRITE_SYSTEM_MESSAGES: false,
      GATEWAY_LOG_LEVEL: 'warn',
      GATEWAY_LOG_FILE: '/var/log/gateway.jsonl',
    },
  );
  assert.equal(
    resolveConfig({ ...required, GATEWAY_REWRITE_SYSTEM_MESSAGES: '1' })
      .GATEWAY_REWRITE_SYSTEM_MESSAGES,
    true,
  );
});

test('decodes process.env without changing it', (t) => {
  process.env['UPSTREAM_API_KEY'] = 'llama-key';
  process.env['GATEWAY_REWRITE_SYSTEM_MESSAGES'] = '0';
  t.after(() => {
    delete process.env['UPSTREAM_API_KEY'];
    delete process.env['GATEWAY_REWRITE_SYSTEM_MESSAGES'];
  });
  const before = { ...process.env };

  assert.equal(resolveConfig(process.env).GATEWAY_REWRITE_SYSTEM_MESSAGES, false);
  assert.deepEqual({ ...process.env }, before);
});

test('requires UPSTREAM_API_KEY', () => {
  assert.throws(
    () => resolveConfig({ GATEWAY_PORT: '5000' }),
    /^Error: UPSTREAM_API_KEY must be set$/,
  );
});

test("refuses values TypeBox's own conversion would accept", () => {
  for (const port of ['', '0', '65536', '1.5', '0x10', '1e3', ' 42']) {
    assert.throws(
      () => resolveConfig({ ...required, GATEWAY_PORT: port }),
      /^Error: GATEWAY_PORT must /,
      JSON.stringify(port),
    );
  }
  for (const size of ['', '0', '101', '1000', '1.5', ' 16']) {
    assert.throws(
      () => resolveConfig({ ...required, GATEWAY_MAX_BODY_MB: size }),
      /^Error: GATEWAY_MAX_BODY_MB must /,
      JSON.stringify(size),
    );
  }
  for (const name of [
    'GATEWAY_HOST',
    'GATEWAY_CLIENT_TOKEN',
    'UPSTREAM_HOST',
    'UPSTREAM_API_KEY',
    'GATEWAY_LOG_FILE',
  ]) {
    assert.throws(
      () => resolveConfig({ ...required, [name]: '' }),
      new RegExp(`^Error: ${name} must `),
    );
  }
  for (const token of ['has space', 'tok!en', 'a=b', '=', 'é']) {
    assert.throws(
      () => resolveConfig({ ...required, GATEWAY_CLIENT_TOKEN: token }),
      /^Error: GATEWAY_CLIENT_TOKEN must /,
      JSON.stringify(token),
    );
  }
  for (const flag of ['', 'true', 'yes']) {
    assert.throws(
      () => resolveConfig({ ...required, GATEWAY_REWRITE_SYSTEM_MESSAGES: flag }),
      /^Error: GATEWAY_REWRITE_SYSTEM_MESSAGES must /,
      JSON.stringify(flag),
    );
  }
  assert.throws(
    () => resolveConfig({ ...required, GATEWAY_LOG_LEVEL: 'warning' }),
    /^Error: GATEWAY_LOG_LEVEL must /,
  );
});

test('stops at the first bad variable, naming it but not its value or the rest of env', () => {
  assert.throws(
    () =>
      resolveConfig({
        ...required,
        GATEWAY_PORT: '70000',
        UPSTREAM_PORT: 'secret-2',
        SOME_TOKEN: 'secret-3',
      }),
    (error: Error) => {
      assert.equal(error.message, 'GATEWAY_PORT must be a port from 1 to 65535');
      assert.equal(error.cause, undefined);
      return true;
    },
  );
  assert.throws(
    () => resolveConfig({ ...required, GATEWAY_PORT: 'secret-1' }),
    (error: Error) => !error.message.includes('secret'),
  );
});
