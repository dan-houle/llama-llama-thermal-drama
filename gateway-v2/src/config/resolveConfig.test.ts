import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults } from "./defaults.ts";
import { resolveConfig } from "./resolveConfig.ts";

test("uses the defaults when nothing is set, and ignores other variables", () => {
  assert.deepEqual(
    resolveConfig({ PATH: "/usr/bin", HOME: "/home/x" }),
    defaults,
  );
});

test("reads each variable", () => {
  assert.deepEqual(
    resolveConfig({
      GATEWAY_PORT: "5000",
      GATEWAY_CLIENT_TOKEN: "client-token",
      UPSTREAM_HOST: "llama.internal",
      UPSTREAM_PORT: "65535",
      UPSTREAM_KEY_FILE: "/keys/llama",
      GATEWAY_MAX_BODY_MB: "1024",
      GATEWAY_REWRITE_SYSTEM_MESSAGES: "0",
      GATEWAY_LOG_LEVEL: "warn",
    }),
    {
      GATEWAY_PORT: 5000,
      GATEWAY_CLIENT_TOKEN: "client-token",
      UPSTREAM_HOST: "llama.internal",
      UPSTREAM_PORT: 65535,
      UPSTREAM_KEY_FILE: "/keys/llama",
      GATEWAY_MAX_BODY_MB: 1024,
      GATEWAY_REWRITE_SYSTEM_MESSAGES: false,
      GATEWAY_LOG_LEVEL: "warn",
    },
  );
  assert.equal(
    resolveConfig({ GATEWAY_REWRITE_SYSTEM_MESSAGES: "1" })
      .GATEWAY_REWRITE_SYSTEM_MESSAGES,
    true,
  );
});

test("refuses values TypeBox's own conversion would accept", () => {
  for (const port of ["", "0", "65536", "1.5", "0x10", "1e3", " 42"]) {
    assert.throws(
      () => resolveConfig({ GATEWAY_PORT: port }),
      /^Error: GATEWAY_PORT must /,
      JSON.stringify(port),
    );
  }
  for (const size of ["", "0", "1025", "1.5", " 16"]) {
    assert.throws(
      () => resolveConfig({ GATEWAY_MAX_BODY_MB: size }),
      /^Error: GATEWAY_MAX_BODY_MB must /,
      JSON.stringify(size),
    );
  }
  for (const name of [
    "GATEWAY_CLIENT_TOKEN",
    "UPSTREAM_HOST",
    "UPSTREAM_KEY_FILE",
  ]) {
    assert.throws(
      () => resolveConfig({ [name]: "" }),
      new RegExp(`^Error: ${name} must `),
    );
  }
  for (const flag of ["", "true", "yes"]) {
    assert.throws(
      () => resolveConfig({ GATEWAY_REWRITE_SYSTEM_MESSAGES: flag }),
      /^Error: GATEWAY_REWRITE_SYSTEM_MESSAGES must /,
      JSON.stringify(flag),
    );
  }
  assert.throws(
    () => resolveConfig({ GATEWAY_LOG_LEVEL: "warning" }),
    /^Error: GATEWAY_LOG_LEVEL must /,
  );
});

test("stops at the first bad variable, naming it but not its value or the rest of env", () => {
  assert.throws(
    () =>
      resolveConfig({
        GATEWAY_PORT: "70000",
        UPSTREAM_PORT: "secret-2",
        SOME_TOKEN: "secret-3",
      }),
    (error: Error) => {
      assert.equal(
        error.message,
        "GATEWAY_PORT must be a port from 1 to 65535",
      );
      assert.equal(error.cause, undefined);
      return true;
    },
  );
  assert.throws(
    () => resolveConfig({ GATEWAY_PORT: "secret-1" }),
    (error: Error) => !error.message.includes("secret"),
  );
});
