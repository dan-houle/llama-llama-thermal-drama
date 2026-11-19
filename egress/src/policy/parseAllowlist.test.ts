import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exampleAllowlist } from './exampleAllowlist.mock.ts';
import { parseAllowlist } from './parseAllowlist.ts';

const validRule = { hosts: ['docs.example.com'], methods: ['GET'], pathPattern: '/.*' };

// JSON is YAML too, so a test can write a file as a plain value.
function parseValue(value: unknown) {
  return parseAllowlist(JSON.stringify(value));
}

test('reads the example file as the allowlist the other tests use', () => {
  const yaml = readFileSync(
    new URL('../../allowlists/allowlist.example.yaml', import.meta.url),
    'utf8',
  );
  assert.deepEqual(parseAllowlist(yaml), exampleAllowlist);
});

test('keeps backslashes as written in a single-quoted pattern', () => {
  const allowlist = parseAllowlist(
    [
      'rules:',
      '  - hosts: [docs.example.com]',
      '    methods: [GET]',
      "    pathPattern: '/refs\\?service=x'",
    ].join('\n'),
  );
  const [rule] = allowlist.get('docs.example.com') ?? [];
  assert.ok(rule);
  assert.equal(rule.pathPattern.test('/refs?service=x'), true);
  assert.equal(rule.pathPattern.test('/refservice=x'), false);
});

test("refuses YAML that doesn't parse cleanly, saying where", () => {
  for (const [yaml, message] of [
    ['rules:\n  - hosts: [a.example.com\n', /^Error: Flow sequence .* at line 3, column 1/],
    ['rules: []\nrules: []\n', /^Error: Map keys must be unique at line 2, column 1/],
    ['rules: []\n---\nrules: []\n', /^Error: Source contains multiple documents/],
    ['rules: !custom []\n', /^Error: Unresolved tag: !custom at line 1, column 8/],
  ] as const) {
    assert.throws(() => parseAllowlist(yaml), message, JSON.stringify(yaml));
  }
});

test('refuses a file without a list of rules', () => {
  assert.throws(() => parseAllowlist(''), { message: 'the allowlist must be object' });
  for (const [value, message] of [
    [[validRule], 'the allowlist must be object'],
    [{}, 'the allowlist must have required properties rules'],
    [{ rules: validRule }, '/rules must be array'],
  ] as const) {
    assert.throws(() => parseValue(value), { message }, JSON.stringify(value));
  }
});

test('reads an empty list of rules as an allowlist that allows nothing', () => {
  assert.deepEqual(parseAllowlist('rules: []\n'), new Map());
});

test('refuses a key the schema does not name', () => {
  const { pathPattern, ...withoutPathPattern } = validRule;
  for (const [value, message] of [
    [{ version: 2, rules: [validRule] }, '/version is not a known key'],
    [{ rules: [{ ...validRule, comment: 'x' }] }, '/rules/0/comment is not a known key'],
    [
      { rules: [{ ...withoutPathPattern, pathPatern: pathPattern }] },
      '/rules/0 must have required properties pathPattern',
    ],
  ] as const) {
    assert.throws(() => parseValue(value), { message }, JSON.stringify(value));
  }
});

test("refuses a host that isn't a plain lowercase name, so none can add to the certificate", () => {
  for (const host of [
    'Docs.example.com',
    'docs.example.com.',
    'localhost',
    '203.0.113.7',
    '*.example.com',
    'docs.example.com:443',
    '-docs.example.com',
    'docs-.example.com',
    'docs..example.com',
    'docs_1.example.com',
    'docs.example.com, DNS:evil.example',
    'docs.example.com\nbasicConstraints = critical, CA:TRUE',
    '',
  ]) {
    assert.throws(
      () => parseValue({ rules: [{ ...validRule, hosts: ['docs.example.com', host] }] }),
      { message: '/rules/0/hosts/1 must be a lowercase host name, such as registry.npmjs.org' },
      JSON.stringify(host),
    );
  }
  for (const [hosts, message] of [
    [[], '/rules/0/hosts must not have fewer than 1 items'],
    ['docs.example.com', '/rules/0/hosts must be array'],
    [[443], '/rules/0/hosts/0 must be string'],
  ] as const) {
    assert.throws(
      () => parseValue({ rules: [{ ...validRule, hosts }] }),
      { message },
      JSON.stringify(hosts),
    );
  }
});

test("refuses a method that isn't one of Node's, in capitals", () => {
  for (const method of ['get', 'Get', 'GETS', 'GET ', 'BREW', '']) {
    assert.throws(
      () => parseValue({ rules: [{ ...validRule, methods: ['GET', method] }] }),
      { message: '/rules/0/methods/1 must be an HTTP method in capitals, such as GET' },
      JSON.stringify(method),
    );
  }
  assert.throws(() => parseValue({ rules: [{ ...validRule, methods: [] }] }), {
    message: '/rules/0/methods must not have fewer than 1 items',
  });
});

test("refuses a pattern that won't compile alone, such as one that escapes the anchors", () => {
  for (const pathPattern of ['(', '[', '*', '\\', '/a)|(/b']) {
    assert.throws(
      () => parseValue({ rules: [{ ...validRule, pathPattern }] }),
      { message: '/rules/0/pathPattern must be a valid regular expression' },
      JSON.stringify(pathPattern),
    );
  }
  assert.throws(() => parseValue({ rules: [{ ...validRule, pathPattern: 42 }] }), {
    message: '/rules/0/pathPattern must be string',
  });
});
