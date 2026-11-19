import { test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate, createPrivateKey } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { issueCertificates } from './issueCertificates.ts';

const hosts = ['registry.npmjs.org', 'github.com', 'api.github.com'];

test('signs a leaf for exactly the given hosts with a new CA', () => {
  const { caCert, leafCert } = issueCertificates(hosts);
  const ca = new X509Certificate(caCert);
  const leaf = new X509Certificate(leafCert);

  assert.equal(ca.ca, true);
  assert.equal(leaf.ca, false);
  assert.ok(leaf.checkIssued(ca));
  assert.ok(leaf.verify(ca.publicKey));
  assert.equal(leaf.subjectAltName, 'DNS:registry.npmjs.org, DNS:github.com, DNS:api.github.com');
  for (const host of hosts) {
    assert.equal(leaf.checkHost(host), host);
  }
  for (const host of ['discord.com', 'www.github.com', 'ltd-egress']) {
    assert.equal(leaf.checkHost(host), undefined, host);
  }
});

test('signs a leaf with no names when there are no hosts', () => {
  const { caCert, leafCert } = issueCertificates([]);
  const leaf = new X509Certificate(leafCert);
  assert.ok(leaf.verify(new X509Certificate(caCert).publicKey));
  assert.equal(leaf.subjectAltName, undefined);
});

test("returns the leaf's own key", () => {
  const { leafCert, leafKey } = issueCertificates(hosts);
  assert.ok(new X509Certificate(leafCert).checkPrivateKey(createPrivateKey(leafKey)));
});

test('makes a new CA and leaf serial each time', () => {
  const first = issueCertificates(hosts);
  const second = issueCertificates(hosts);
  assert.notEqual(
    new X509Certificate(first.caCert).fingerprint256,
    new X509Certificate(second.caCert).fingerprint256,
  );
  assert.notEqual(
    new X509Certificate(first.leafCert).serialNumber,
    new X509Certificate(second.leafCert).serialNumber,
  );
});

test('leaves no working directory, and so no CA key, behind', () => {
  const before = new Set(workingDirectories());
  issueCertificates(hosts);
  assert.deepEqual(
    workingDirectories().filter((name) => !before.has(name)),
    [],
  );
});

function workingDirectories(): string[] {
  return readdirSync(tmpdir()).filter((name) => name.startsWith('ltd-egress-'));
}
