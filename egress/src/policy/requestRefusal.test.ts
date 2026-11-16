import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestRefusal } from './requestRefusal.ts';

const allowed = {
  connectHost: 'registry.npmjs.org',
  sni: 'registry.npmjs.org',
  method: 'GET',
  target: '/lodash?write=true',
  hostHeaders: ['registry.npmjs.org'],
  upgrade: false,
  hasBody: false,
};

// A request whose names all match a tunnel to host.
function requestTo(host: string, method: string, target: string) {
  return {
    connectHost: host,
    sni: host,
    method,
    target,
    hostHeaders: [host],
    upgrade: false,
    hasBody: false,
  };
}

const readOnlyHosts = ['registry.npmjs.org', 'raw.githubusercontent.com', 'api.github.com'];

test('allows a request whose names are all the CONNECT host', () => {
  assert.equal(requestRefusal(allowed), null);
});

test('allows the default port in the Host header', () => {
  assert.equal(requestRefusal({ ...allowed, hostHeaders: ['registry.npmjs.org:443'] }), null);
});

test('refuses an SNI other than the CONNECT host, or none', () => {
  for (const sni of [
    'discord.com',
    'Registry.npmjs.org',
    'registry.npmjs.org.',
    'evil.registry.npmjs.org',
    undefined,
  ]) {
    assert.equal(requestRefusal({ ...allowed, sni }), "SNI doesn't match the tunnel", String(sni));
  }
});

test('refuses a request line that is not a plain path', () => {
  for (const target of [
    'https://discord.com/',
    'https://registry.npmjs.org/lodash',
    'http://registry.npmjs.org/lodash',
    'registry.npmjs.org:443',
    '*',
    '',
  ]) {
    assert.equal(
      requestRefusal({ ...allowed, target }),
      'request line must be a plain path',
      JSON.stringify(target),
    );
  }
});

test('refuses no Host header, or more than one', () => {
  for (const hostHeaders of [
    [],
    ['registry.npmjs.org', 'registry.npmjs.org'],
    ['registry.npmjs.org', 'discord.com'],
  ]) {
    assert.equal(
      requestRefusal({ ...allowed, hostHeaders }),
      'needs exactly one Host header',
      JSON.stringify(hostHeaders),
    );
  }
});

test('refuses a Host other than the CONNECT host', () => {
  for (const hostHeader of [
    'discord.com',
    'Registry.npmjs.org',
    'registry.npmjs.org.',
    'registry.npmjs.org:8443',
    'registry.npmjs.org:',
    'registry.npmjs.org.evil.example',
    '',
  ]) {
    assert.equal(
      requestRefusal({ ...allowed, hostHeaders: [hostHeader] }),
      "Host doesn't match the tunnel",
      JSON.stringify(hostHeader),
    );
  }
});

test('refuses an upgrade', () => {
  assert.equal(requestRefusal({ ...allowed, upgrade: true }), 'upgrades not allowed');
});

test('refuses a GET or HEAD with a body', () => {
  for (const method of ['GET', 'HEAD']) {
    assert.equal(
      requestRefusal({ ...allowed, method, hasBody: true }),
      "GET and HEAD can't have a body",
      method,
    );
  }
});

test("allows a body on git fetch's POST", () => {
  const request = requestTo('github.com', 'POST', '/octocat/Hello-World/git-upload-pack');
  assert.equal(requestRefusal({ ...request, hasBody: true }), null);
});

test('allows reads of any path from the registry, raw files and the API', () => {
  for (const host of readOnlyHosts) {
    for (const method of ['GET', 'HEAD']) {
      for (const target of ['/', '/@types%2fnode', '/lodash/-/lodash-4.17.21.tgz', '/a/b?c=d']) {
        assert.equal(
          requestRefusal(requestTo(host, method, target)),
          null,
          `${host} ${method} ${target}`,
        );
      }
    }
  }
});

test('refuses any other method to the registry, raw files and the API', () => {
  for (const host of readOnlyHosts) {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      assert.equal(
        requestRefusal(requestTo(host, method, '/lodash')),
        'method or path not allowed',
        `${host} ${method}`,
      );
    }
  }
});

test('allows git clone and fetch from github.com', () => {
  for (const [method, target] of [
    ['GET', '/octocat/Hello-World/info/refs?service=git-upload-pack'],
    ['GET', '/octocat/Hello-World.git/info/refs?service=git-upload-pack'],
    ['POST', '/octocat/Hello-World/git-upload-pack'],
    ['POST', '/expressjs/express.git/git-upload-pack'],
    ['POST', '/a_b/c-d.e/git-upload-pack'],
    ['GET', '/microsoft/.github/info/refs?service=git-upload-pack'],
    ['POST', '/microsoft/.github/git-upload-pack'],
  ] as const) {
    assert.equal(
      requestRefusal(requestTo('github.com', method, target)),
      null,
      `${method} ${target}`,
    );
  }
});

test('refuses git push, pages and path tricks on github.com', () => {
  for (const [method, target] of [
    ['GET', '/octocat/Hello-World/info/refs?service=git-receive-pack'],
    ['POST', '/octocat/Hello-World/git-receive-pack'],
    ['PUT', '/octocat/Hello-World/git-upload-pack'],
    ['HEAD', '/octocat/Hello-World/info/refs?service=git-upload-pack'],
    ['POST', '/session'],
    ['GET', '/'],
    ['GET', '/octocat/Hello-World'],
    ['GET', '/octocat/Hello-World/archive/refs/heads/master.tar.gz'],
    ['GET', '/octocat/Hello-World/info/refs'],
    ['GET', '/octocat/Hello-World/info/refs?service=git-upload-pack&x=1'],
    ['GET', '/octocat/Hello-World/info/refs?service=git-upload-pack/'],
    ['POST', '/octocat/Hello-World/git-upload-pack?x=1'],
    ['POST', '/octocat/Hello-World/git-upload-pack/'],
    ['POST', '/octocat/../login/git-upload-pack'],
    ['POST', '/octocat%2f..%2flogin/x/git-upload-pack'],
    ['POST', '/.hidden/repo/git-upload-pack'],
    ['POST', '/a/b/c/git-upload-pack'],
    ['POST', '//octocat/Hello-World/git-upload-pack'],
  ] as const) {
    assert.equal(
      requestRefusal(requestTo('github.com', method, target)),
      'method or path not allowed',
      `${method} ${target}`,
    );
  }
});

test('refuses everything in a tunnel to a host with no rules', () => {
  assert.equal(requestRefusal(requestTo('discord.com', 'GET', '/')), 'method or path not allowed');
});
