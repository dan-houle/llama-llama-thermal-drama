import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "./defaults.ts";
import { readConfig } from "./readConfig.ts";

const token = { GATEWAY_CLIENT_TOKEN: "client-token" };

test("uses the defaults when only the token is set", () => {
  assert.deepEqual(readConfig(token), {
    ...DEFAULTS,
    clientToken: "client-token",
  });
});

test("takes each setting from its variable", () => {
  assert.deepEqual(
    readConfig({
      GATEWAY_HOST: "0.0.0.0",
      GATEWAY_PORT: "19930",
      UPSTREAM_HOST: "llama",
      UPSTREAM_PORT: "19931",
      GATEWAY_REWRITE_SYSTEM_MESSAGES: "0",
      GATEWAY_MAX_BODY_MB: "4",
      GATEWAY_CLIENT_TOKEN: "client-token",
      UPSTREAM_KEY_FILE: "/run/key",
      GATEWAY_LOG_FILE: "/logs/gateway.jsonl",
      GATEWAY_LOG_MAX_MB: "5",
      GATEWAY_LOG_ROTATED_FILES: "2",
      GATEWAY_LOG_LEVEL: "debug",
    }),
    {
      listenHost: "0.0.0.0",
      listenPort: 19930,
      upstreamHost: "llama",
      upstreamPort: 19931,
      rewriteSystemMessages: false,
      maxBodyMegabytes: 4,
      clientToken: "client-token",
      upstreamKeyFile: "/run/key",
      logFile: "/logs/gateway.jsonl",
      logMaxMegabytes: 5,
      logRotatedFilesKept: 2,
      logLevel: "debug",
    },
  );
  assert.equal(
    readConfig({ ...token, GATEWAY_REWRITE_SYSTEM_MESSAGES: "1" })
      .rewriteSystemMessages,
    true,
  );
});

test("treats an empty variable as unset", () => {
  const config = readConfig({
    ...token,
    GATEWAY_PORT: "",
    GATEWAY_REWRITE_SYSTEM_MESSAGES: "",
  });
  assert.equal(config.listenPort, DEFAULTS.listenPort);
  assert.equal(config.rewriteSystemMessages, DEFAULTS.rewriteSystemMessages);
});

test("refuses a number that isn't whole or is out of range", () => {
  for (const [name, value, range] of [
    ["GATEWAY_PORT", "abc", "0 to 65535"],
    ["GATEWAY_PORT", "-1", "0 to 65535"],
    ["GATEWAY_PORT", "1.5", "0 to 65535"],
    ["GATEWAY_PORT", "65536", "0 to 65535"],
    ["GATEWAY_PORT", " 80", "0 to 65535"],
    ["UPSTREAM_PORT", "0", "1 to 65535"],
    ["GATEWAY_MAX_BODY_MB", "0", "1 to 100"],
    ["GATEWAY_MAX_BODY_MB", "101", "1 to 100"],
    ["GATEWAY_LOG_MAX_MB", "0", "1 to 100000"],
    ["GATEWAY_LOG_ROTATED_FILES", "0", "1 to 1000"],
    ["GATEWAY_LOG_ROTATED_FILES", "1001", "1 to 1000"],
  ] as const) {
    assert.throws(
      () => readConfig({ ...token, [name]: value }),
      { message: `${name} must be a whole number from ${range}` },
      `${name}=${value}`,
    );
  }
});

test("refuses a rewrite flag other than 0 or 1", () => {
  for (const flag of ["off", "false", "2"]) {
    assert.throws(
      () => readConfig({ ...token, GATEWAY_REWRITE_SYSTEM_MESSAGES: flag }),
      /GATEWAY_REWRITE_SYSTEM_MESSAGES must be 0 or 1/,
      flag,
    );
  }
});

test("refuses a log level LogTape doesn't have", () => {
  for (const level of ["INFO", "warn", "verbose"]) {
    assert.throws(
      () => readConfig({ ...token, GATEWAY_LOG_LEVEL: level }),
      {
        message:
          "GATEWAY_LOG_LEVEL must be one of " +
          "trace, debug, info, warning, error, fatal",
      },
      level,
    );
  }
});

test("reports every problem at once", () => {
  assert.throws(
    () =>
      readConfig({ UPSTREAM_PORT: "x", GATEWAY_REWRITE_SYSTEM_MESSAGES: "x" }),
    {
      message:
        "UPSTREAM_PORT must be a whole number from 1 to 65535; " +
        "GATEWAY_REWRITE_SYSTEM_MESSAGES must be 0 or 1; GATEWAY_CLIENT_TOKEN is not set",
    },
  );
});
