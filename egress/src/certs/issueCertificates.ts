// A new CA and one leaf for the allowlisted hosts, made with openssl since
// Node can't create certificates. The CA's key is deleted with the working
// directory, so even a compromised proxy can't mint a certificate for another
// name.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Certificates } from "./types/Certificates.ts";

// Outlasts any run, since each start makes new certificates.
const VALID_DAYS = "90";

// Plain sections, which LibreSSL accepts as well as OpenSSL.
const OPENSSL_CONFIG = `[req]
distinguished_name = dn
[dn]
[ca]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
`;

function leafExtensions(hosts: readonly string[]): string {
  const names: string[] = [];
  for (const host of hosts) names.push(`DNS:${host}`);
  return `basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = ${names.join(", ")}
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
`;
}

export function issueCertificates(hosts: readonly string[]): Certificates {
  const dir = mkdtempSync(join(tmpdir(), "ltd-egress-"));
  try {
    writeFileSync(join(dir, "openssl.cnf"), OPENSSL_CONFIG);
    writeFileSync(join(dir, "leaf.ext"), leafExtensions(hosts));
    openssl(
      dir,
      "ecparam",
      "-name",
      "prime256v1",
      "-genkey",
      "-noout",
      "-out",
      "ca.key",
    );
    openssl(
      dir,
      "req",
      "-new",
      "-x509",
      "-sha256",
      "-days",
      VALID_DAYS,
      "-config",
      "openssl.cnf",
      "-extensions",
      "ca",
      "-key",
      "ca.key",
      "-subj",
      "/CN=ltd-egress per-start CA",
      "-out",
      "ca.pem",
    );
    openssl(
      dir,
      "ecparam",
      "-name",
      "prime256v1",
      "-genkey",
      "-noout",
      "-out",
      "leaf.key",
    );
    openssl(
      dir,
      "req",
      "-new",
      "-config",
      "openssl.cnf",
      "-key",
      "leaf.key",
      "-subj",
      `/CN=${hosts[0]}`,
      "-out",
      "leaf.csr",
    );
    openssl(
      dir,
      "x509",
      "-req",
      "-sha256",
      "-days",
      VALID_DAYS,
      "-set_serial",
      randomSerial(),
      "-in",
      "leaf.csr",
      "-CA",
      "ca.pem",
      "-CAkey",
      "ca.key",
      "-extfile",
      "leaf.ext",
      "-out",
      "leaf.pem",
    );
    return {
      caCert: readFileSync(join(dir, "ca.pem"), "utf8"),
      leafCert: readFileSync(join(dir, "leaf.pem"), "utf8"),
      leafKey: readFileSync(join(dir, "leaf.key"), "utf8"),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Throws with openssl's error output if it fails.
function openssl(dir: string, ...args: string[]): void {
  execFileSync("openssl", args, {
    cwd: dir,
    stdio: ["ignore", "ignore", "pipe"],
  });
}

// 16 random bytes as a positive hex integer: a set top bit reads as negative.
function randomSerial(): string {
  const bytes = randomBytes(16);
  bytes.writeUInt8(bytes.readUInt8(0) & 0x7f, 0);
  return `0x${bytes.toString("hex")}`;
}
