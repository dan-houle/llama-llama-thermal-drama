import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkServerIdentity, type PeerCertificate } from 'node:tls';
import { toLoggable } from './toLoggable.ts';

test('copies plain values, and leaves the fields as they were', () => {
  const fields = { method: 'GET', status: 200, ok: true, nothing: null, site: { headers: ['a'] } };

  const loggable = toLoggable(fields);

  assert.deepEqual(loggable, fields);
  assert.notEqual(loggable['site'], fields.site);
});

test('writes a bigint as a string, and a function or symbol as undefined', () => {
  assert.deepEqual(toLoggable({ big: 10n, call: () => 1, tag: Symbol('x') }), {
    big: '10',
    call: undefined,
    tag: undefined,
  });
});

test('uses what toJSON returns, as JSON.stringify would', () => {
  assert.deepEqual(toLoggable({ when: new Date(0), raw: Buffer.from('hi') }), {
    when: '1970-01-01T00:00:00.000Z',
    raw: { type: 'Buffer', data: [104, 105] },
  });
});

test('describes an error under any key by its type, message, stack and own properties', () => {
  const err = Object.assign(new TypeError('no such file'), { code: 'ENOENT', syscall: 'open' });

  assert.deepEqual(toLoggable({ allowlist: { readError: err } }), {
    allowlist: {
      readError: {
        type: 'TypeError',
        message: 'no such file',
        stack: err.stack,
        code: 'ENOENT',
        syscall: 'open',
      },
    },
  });
});

test("writes [Circular] for an object inside itself, such as a TLS error's certificate", () => {
  // A self-signed root is its own issuer.
  const cert: Record<string, unknown> = { subject: { CN: 'other.example' } };
  cert['issuerCertificate'] = cert;
  const err = checkServerIdentity('registry.npmjs.org', cert as unknown as PeerCertificate);
  const selfReferring = Object.assign(new Error('loop'), { self: undefined as unknown });
  selfReferring.self = selfReferring;

  const loggable = toLoggable({ err, other: selfReferring });

  const described = loggable['err'] as Record<string, Record<string, unknown>>;
  assert.equal(described['cert']?.['issuerCertificate'], '[Circular]');
  assert.equal((loggable['other'] as Record<string, unknown>)['self'], '[Circular]');
});

test('writes an object seen twice, but not inside itself, both times', () => {
  const repeated = { size: 1 };

  assert.deepEqual(toLoggable({ first: repeated, second: [repeated] }), {
    first: { size: 1 },
    second: [{ size: 1 }],
  });
});
