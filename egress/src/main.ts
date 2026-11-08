// Starts the egress proxy: reads the allowlist, makes a new CA and leaf,
// writes the CA certificate for clients, and listens. Anything that fails
// before it listens exits, so there's no proxy rather than an open one.
//   EGRESS_HOST     address to listen on (default 127.0.0.1)
//   EGRESS_PORT     port to listen on (default 3128)
//   EGRESS_CA_CERT  where to write the CA certificate
//                   (default egress/certs/ca.pem)
//   TMPDIR          where the keys are made, then deleted
import { W_OK } from "node:constants";
import { accessSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { issueCertificates } from "./certs/issueCertificates.ts";
import { RequestLog } from "./log/RequestLog.ts";
import { Allowlist } from "./policy/Allowlist.ts";
import { EgressServer } from "./inbound/EgressServer.ts";
import { Forwarder } from "./outbound/Forwarder.ts";

const here = dirname(fileURLToPath(import.meta.url));
// The repo's logs/, two levels up from this file.
const logRoot = join(here, "..", "..", "logs", "egress");
const listenHost = process.env["EGRESS_HOST"] ?? "127.0.0.1";
const listenPort = Number(process.env["EGRESS_PORT"] ?? 3128);
const caCertPath =
  process.env["EGRESS_CA_CERT"] ?? join(here, "..", "certs", "ca.pem");

const allowlist = startupStep(
  "read allowlist.json",
  () => new Allowlist(readFileSync(join(here, "..", "allowlist.json"), "utf8")),
);
// Every way out is logged, so a log directory that can't be written stops
// the proxy here rather than after its first request.
startupStep(`write to ${logRoot}`, () => {
  mkdirSync(logRoot, { recursive: true });
  accessSync(logRoot, W_OK);
});
const certificates = startupStep("make certificates with openssl", () =>
  issueCertificates(allowlist.hosts),
);
startupStep(`write the CA certificate to ${caCertPath}`, () => {
  mkdirSync(dirname(caCertPath), { recursive: true });
  writeFileSync(caCertPath, certificates.caCert);
});

const log = new RequestLog(logRoot, new Date());
const server = new EgressServer({
  allowlist,
  leafCert: certificates.leafCert,
  leafKey: certificates.leafKey,
  log,
  forwarder: new Forwarder(),
});

try {
  await server.listen(listenPort, listenHost);
} catch (err) {
  console.error(
    `egress: cannot listen on ${listenHost}:${listenPort}: ${(err as Error).message}`,
  );
  process.exit(1);
}
console.log(
  `egress: ${listenHost}:${listenPort}, ${allowlist.hosts.length} hosts allowed, ` +
    `CA certificate at ${caCertPath}, logging to ${log.directory}`,
);

function startupStep<T>(what: string, step: () => T): T {
  try {
    return step();
  } catch (err) {
    console.error(`egress: cannot ${what}: ${(err as Error).message}`);
    process.exit(1);
  }
}
