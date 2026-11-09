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
      GATEWAY_FOLD_SYSTEM: "0",
      GATEWAY_MAX_BODY_MB: "4",
      GATEWAY_CLIENT_TOKEN: "client-token",
      GATEWAY_KEY_FILE: "/run/key",
      GATEWAY_LOG_FILE: "/logs/gateway.jsonl",
      GATEWAY_LOG_MAX_MB: "5",
      GATEWAY_LOG_MAX_FILES: "2",
      GATEWAY_LOG_LEVEL: "debug",
    }),
    {
      listenHost: "0.0.0.0",
      listenPort: 19930,
      upstreamHost: "llama",
      upstreamPort: 19931,
      fold: false,
      maxBodyMegabytes: 4,
      clientToken: "client-token",
      keyFile: "/run/key",
      logFile: "/logs/gateway.jsonl",
      logMaxMegabytes: 5,
      logMaxFiles: 2,
      logLevel: "debug",
    },
  );
  assert.equal(readConfig({ ...token, GATEWAY_FOLD_SYSTEM: "1" }).fold, true);
});

test("treats an empty variable as unset", () => {
  const config = readConfig({
    ...token,
    GATEWAY_PORT: "",
    GATEWAY_FOLD_SYSTEM: "",
  });
  assert.equal(config.listenPort, DEFAULTS.listenPort);
  assert.equal(config.fold, DEFAULTS.fold);
});

test("refuses a number that isn't whole or is out of range", () => {
  for (const [name, value, range] of [
    ["GATEWAY_PORT", "abc", "0 to 65535"],
    ["GATEWAY_PORT", "-1", "0 to 65535"],
    ["GATEWAY_PORT", "1.5", "0 to 65535"],
    ["GATEWAY_PORT", "65536", "0 to 65535"],
    ["GATEWAY_PORT", " 80", "0 to 65535"],
    ["UPSTREAM_PORT", "0", "1 to 65535"],
    ["GATEWAY_MAX_BODY_MB", "0", "1 to 1024"],
    ["GATEWAY_MAX_BODY_MB", "1025", "1 to 1024"],
    ["GATEWAY_LOG_MAX_MB", "0", "1 to 100000"],
    ["GATEWAY_LOG_MAX_FILES", "0", "1 to 1000"],
    ["GATEWAY_LOG_MAX_FILES", "1001", "1 to 1000"],
  ] as const) {
    assert.throws(
      () => readConfig({ ...token, [name]: value }),
      { message: `${name} must be a whole number from ${range}` },
      `${name}=${value}`,
    );
  }
});

test("refuses a fold flag other than 0 or 1", () => {
  for (const flag of ["off", "false", "2"]) {
    assert.throws(
      () => readConfig({ ...token, GATEWAY_FOLD_SYSTEM: flag }),
      /GATEWAY_FOLD_SYSTEM must be 0 or 1/,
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
    () => readConfig({ UPSTREAM_PORT: "x", GATEWAY_FOLD_SYSTEM: "x" }),
    {
      message:
        "UPSTREAM_PORT must be a whole number from 1 to 65535; " +
        "GATEWAY_FOLD_SYSTEM must be 0 or 1; GATEWAY_CLIENT_TOKEN is not set",
    },
  );
});
