import { test } from "node:test";
import assert from "node:assert/strict";
import { X509Certificate, createPrivateKey } from "node:crypto";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { issueCertificates } from "./issueCertificates.ts";

const hosts = ["registry.npmjs.org", "github.com", "api.github.com"];

test("the leaf is signed by the CA and names only the allowlisted hosts", () => {
  const { caCert, leafCert } = issueCertificates(hosts);
  const ca = new X509Certificate(caCert);
  const leaf = new X509Certificate(leafCert);
  assert.equal(ca.ca, true);
  assert.equal(leaf.ca, false);
  assert.ok(leaf.verify(ca.publicKey));
  assert.ok(leaf.checkIssued(ca));
  for (const host of hosts) assert.equal(leaf.checkHost(host), host);
  assert.equal(leaf.checkHost("discord.com"), undefined);
  assert.equal(leaf.checkHost("www.github.com"), undefined);
  assert.match(
    leaf.subjectAltName ?? "",
    /^DNS:registry\.npmjs\.org, DNS:github\.com/,
  );
});

test("the leaf's key matches the leaf", () => {
  const { leafCert, leafKey } = issueCertificates(hosts);
  const leaf = new X509Certificate(leafCert);
  assert.ok(leaf.checkPrivateKey(createPrivateKey(leafKey)));
});

test("each call makes a new CA", () => {
  const first = new X509Certificate(issueCertificates(hosts).caCert);
  const second = new X509Certificate(issueCertificates(hosts).caCert);
  assert.notEqual(first.fingerprint256, second.fingerprint256);
});

test("leaves no keys behind in the temporary directory", () => {
  issueCertificates(hosts);
  const leftovers = readdirSync(tmpdir()).filter((name) =>
    name.startsWith("ltd-egress-"),
  );
  assert.deepEqual(leftovers, []);
});
