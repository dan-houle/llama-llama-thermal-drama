// main.ts as a process. It refuses to start without a token or a key, and
// otherwise says where it listens and logs. It gets a temporary key and log,
// never the real key file or logs/.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const main = fileURLToPath(new URL("./main.ts", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "ltd-gateway-main-test-"));
const upstreamKeyFile = join(dir, "key");
const logFile = join(dir, "logs", "gateway.jsonl");
writeFileSync(upstreamKeyFile, "test-key\n");

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

function env(settings: Record<string, string>): Record<string, string> {
  return {
    PATH: process.env["PATH"] ?? "",
    GATEWAY_PORT: "0",
    GATEWAY_LOG_FILE: logFile,
    ...settings,
  };
}

function exitOf(settings: Record<string, string>): {
  status: number | null;
  stderr: string;
} {
  const result = spawnSync(process.execPath, [main], {
    env: env(settings),
    encoding: "utf8",
    timeout: 10000,
  });
  return { status: result.status, stderr: result.stderr };
}

test("exits without a client token", () => {
  const { status, stderr } = exitOf({ UPSTREAM_KEY_FILE: upstreamKeyFile });
  assert.equal(status, 1);
  assert.match(stderr, /GATEWAY_CLIENT_TOKEN is not set/);
});

test("exits when the key can't be read", () => {
  const { status, stderr } = exitOf({
    GATEWAY_CLIENT_TOKEN: "token",
    UPSTREAM_KEY_FILE: join(dir, "missing"),
  });
  assert.equal(status, 1);
  assert.match(stderr, /cannot read/);
});

test("starts with a token and a key, says where it logs, and stops on SIGTERM", async () => {
  const child = spawn(process.execPath, [main], {
    env: env({
      GATEWAY_CLIENT_TOKEN: "token",
      UPSTREAM_KEY_FILE: upstreamKeyFile,
    }),
  });
  const [line] = (await once(child.stdout, "data")) as [Buffer];
  child.kill("SIGTERM");
  const [code] = (await once(child, "exit")) as [number | null];
  assert.equal(code, 0);
  assert.match(
    line.toString(),
    /^\d{2}:\d{2}:\d{2}\.\d{3}Z \[INF\] gateway: 127\.0\.0\.1:0 -> 127\.0\.0\.1:9931, system message rewrite on, logging info to \S+\/logs\/gateway\.jsonl\n$/,
  );
  // Its properties go beside LogTape's fields without replacing them, and
  // the stop is flushed to the file before it exits.
  const lines = readFileSync(logFile, "utf8").trim().split("\n");
  const written = JSON.parse(lines[0] ?? "");
  assert.equal(written.level, "INFO");
  assert.equal(written.logLevel, "info");
  assert.equal(JSON.parse(lines.at(-1) ?? "").message, "stopping");
});
