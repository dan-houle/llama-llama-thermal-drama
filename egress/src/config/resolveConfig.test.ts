import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from './defaults.ts';
import { resolveConfig } from './resolveConfig.ts';

test('uses the defaults for what is unset, and ignores other variables', () => {
  assert.deepEqual(resolveConfig({ PATH: '/usr/bin', HOME: '/home/x' }), defaults);
});

test('reads each variable', () => {
  assert.deepEqual(
    resolveConfig({
      EGRESS_HOST: '0.0.0.0',
      EGRESS_PORT: '65535',
      EGRESS_MAX_CONNECTIONS: '4096',
      EGRESS_HANDSHAKE_SECONDS: '1',
      EGRESS_REQUEST_HEAD_SECONDS: '120',
      EGRESS_TUNNEL_IDLE_SECONDS: '3600',
      EGRESS_SITE_IDLE_SECONDS: '30',
      EGRESS_LOG_LEVEL: 'debug',
      EGRESS_STDOUT_LOG_LEVEL: 'warn',
      EGRESS_LOG_FILE: '/var/log/egress.jsonl',
      EGRESS_CA_CERT: '/certs/ca.pem',
      EGRESS_ALLOWLIST_FILE: 'allowlists/strict.yaml',
    }),
    {
      EGRESS_HOST: '0.0.0.0',
      EGRESS_PORT: 65535,
      EGRESS_MAX_CONNECTIONS: 4096,
      EGRESS_HANDSHAKE_SECONDS: 1,
      EGRESS_REQUEST_HEAD_SECONDS: 120,
      EGRESS_TUNNEL_IDLE_SECONDS: 3600,
      EGRESS_SITE_IDLE_SECONDS: 30,
      EGRESS_LOG_LEVEL: 'debug',
      EGRESS_STDOUT_LOG_LEVEL: 'warn',
      EGRESS_LOG_FILE: '/var/log/egress.jsonl',
      EGRESS_CA_CERT: '/certs/ca.pem',
      EGRESS_ALLOWLIST_FILE: 'allowlists/strict.yaml',
    },
  );
});

test('decodes process.env without changing it', (t) => {
  process.env['EGRESS_PORT'] = '5000';
  t.after(() => {
    delete process.env['EGRESS_PORT'];
  });
  const before = { ...process.env };

  assert.equal(resolveConfig(process.env).EGRESS_PORT, 5000);
  assert.deepEqual({ ...process.env }, before);
});

test("refuses invalid values, including ports TypeBox's own conversion would accept", () => {
  for (const port of ['', '0', '65536', '1.5', '0x10', '1e3', ' 42', '-1']) {
    assert.throws(
      () => resolveConfig({ EGRESS_PORT: port }),
      /^Error: EGRESS_PORT must /,
      JSON.stringify(port),
    );
  }
  for (const name of [
    'EGRESS_HANDSHAKE_SECONDS',
    'EGRESS_REQUEST_HEAD_SECONDS',
    'EGRESS_TUNNEL_IDLE_SECONDS',
    'EGRESS_SITE_IDLE_SECONDS',
  ]) {
    for (const seconds of ['', '0', '3601', '1.5', '1e3', '-1']) {
      assert.throws(
        () => resolveConfig({ [name]: seconds }),
        new RegExp(`^Error: ${name} must `),
        `${name}=${JSON.stringify(seconds)}`,
      );
    }
  }
  for (const count of ['', '0', '4097', '1.5', '-1']) {
    assert.throws(
      () => resolveConfig({ EGRESS_MAX_CONNECTIONS: count }),
      /^Error: EGRESS_MAX_CONNECTIONS must /,
      JSON.stringify(count),
    );
  }
  for (const name of [
    'EGRESS_HOST',
    'EGRESS_LOG_FILE',
    'EGRESS_CA_CERT',
    'EGRESS_ALLOWLIST_FILE',
  ]) {
    assert.throws(() => resolveConfig({ [name]: '' }), new RegExp(`^Error: ${name} must `));
  }
  for (const name of ['EGRESS_LOG_LEVEL', 'EGRESS_STDOUT_LOG_LEVEL']) {
    for (const level of ['', 'warning', 'INFO']) {
      assert.throws(
        () => resolveConfig({ [name]: level }),
        new RegExp(`^Error: ${name} must `),
        `${name}=${JSON.stringify(level)}`,
      );
    }
  }
});

test('stops at the first bad variable, naming it but not its value', () => {
  assert.throws(
    () => resolveConfig({ EGRESS_PORT: '70000', EGRESS_LOG_LEVEL: 'secret-2' }),
    (error: Error) => {
      assert.equal(error.message, 'EGRESS_PORT must be a port from 1 to 65535');
      return true;
    },
  );
  assert.throws(
    () => resolveConfig({ EGRESS_PORT: 'secret-1' }),
    (error: Error) => !error.message.includes('secret'),
  );
});
