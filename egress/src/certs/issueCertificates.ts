import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOpenssl } from './runOpenssl.ts';
import type { Certificates } from './types/Certificates.ts';

// Outlasts any run, since each start makes new certificates.
const VALID_DAYS = '90';

// Plain sections, which LibreSSL accepts as well as OpenSSL.
const OPENSSL_CONFIG = `[req]
distinguished_name = dn
[dn]
[ca]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
`;

// A new CA and one leaf for the given hosts, made with openssl since Node can't make certificates.
// The CA's key is deleted with the working directory, so even a compromised proxy can't issue a
// certificate for another name.
export function issueCertificates(hosts: string[]): Certificates {
  const leafExtensions = `basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = ${hosts.map((host) => `DNS:${host}`).join(', ')}
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid
`;
  // Random, so a client that remembers serials never sees the same one from two CAs.
  const leafSerial = `0x${randomBytes(16).toString('hex')}`;

  const directory = mkdtempSync(join(tmpdir(), 'ltd-egress-'));
  try {
    writeFileSync(join(directory, 'openssl.cnf'), OPENSSL_CONFIG);
    writeFileSync(join(directory, 'leaf.ext'), leafExtensions);
    runOpenssl(directory, [
      'ecparam',
      '-name',
      'prime256v1',
      '-genkey',
      '-noout',
      '-out',
      'ca.key',
    ]);
    runOpenssl(directory, [
      'req',
      '-new',
      '-x509',
      '-sha256',
      '-days',
      VALID_DAYS,
      '-config',
      'openssl.cnf',
      '-extensions',
      'ca',
      '-key',
      'ca.key',
      '-subj',
      '/CN=ltd-egress per-start CA',
      '-out',
      'ca.pem',
    ]);
    runOpenssl(directory, [
      'ecparam',
      '-name',
      'prime256v1',
      '-genkey',
      '-noout',
      '-out',
      'leaf.key',
    ]);
    runOpenssl(directory, [
      'req',
      '-new',
      '-config',
      'openssl.cnf',
      '-key',
      'leaf.key',
      '-subj',
      '/CN=ltd-egress',
      '-out',
      'leaf.csr',
    ]);
    runOpenssl(directory, [
      'x509',
      '-req',
      '-sha256',
      '-days',
      VALID_DAYS,
      '-set_serial',
      leafSerial,
      '-in',
      'leaf.csr',
      '-CA',
      'ca.pem',
      '-CAkey',
      'ca.key',
      '-extfile',
      'leaf.ext',
      '-out',
      'leaf.pem',
    ]);
    return {
      caCert: readFileSync(join(directory, 'ca.pem'), 'utf8'),
      leafCert: readFileSync(join(directory, 'leaf.pem'), 'utf8'),
      leafKey: readFileSync(join(directory, 'leaf.key'), 'utf8'),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
