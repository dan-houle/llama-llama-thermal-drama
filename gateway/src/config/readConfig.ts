import { getLogLevels, isLogLevel, type LogLevel } from "@logtape/logtape";
import { DEFAULTS } from "./defaults.ts";
import type { Config } from "./types/Config.ts";

export function readConfig(env: NodeJS.ProcessEnv): Config {
  const problems: string[] = [];
  const config: Config = {
    listenHost: nonEmptyValueOf(env, "GATEWAY_HOST") ?? DEFAULTS.listenHost,
    listenPort: wholeNumberOf(
      env,
      "GATEWAY_PORT",
      DEFAULTS.listenPort,
      0,
      65535,
      problems,
    ),
    upstreamHost:
      nonEmptyValueOf(env, "UPSTREAM_HOST") ?? DEFAULTS.upstreamHost,
    upstreamPort: wholeNumberOf(
      env,
      "UPSTREAM_PORT",
      DEFAULTS.upstreamPort,
      1,
      65535,
      problems,
    ),
    rewriteSystemMessages: flagOf(
      env,
      "GATEWAY_REWRITE_SYSTEM_MESSAGES",
      DEFAULTS.rewriteSystemMessages,
      problems,
    ),
    // Above 100 needs a higher mem_limit for the gateway in compose.yaml.
    maxBodyMegabytes: wholeNumberOf(
      env,
      "GATEWAY_MAX_BODY_MB",
      DEFAULTS.maxBodyMegabytes,
      1,
      100,
      problems,
    ),
    clientToken: nonEmptyValueOf(env, "GATEWAY_CLIENT_TOKEN") ?? "",
    upstreamKeyFile:
      nonEmptyValueOf(env, "UPSTREAM_KEY_FILE") ?? DEFAULTS.upstreamKeyFile,
    logFile: nonEmptyValueOf(env, "GATEWAY_LOG_FILE") ?? DEFAULTS.logFile,
    logMaxMegabytes: wholeNumberOf(
      env,
      "GATEWAY_LOG_MAX_MB",
      DEFAULTS.logMaxMegabytes,
      1,
      100000,
      problems,
    ),
    // LogTape's limit.
    logRotatedFilesKept: wholeNumberOf(
      env,
      "GATEWAY_LOG_ROTATED_FILES",
      DEFAULTS.logRotatedFilesKept,
      1,
      1000,
      problems,
    ),
    logLevel: logLevelOf(env, "GATEWAY_LOG_LEVEL", DEFAULTS.logLevel, problems),
  };
  if (config.clientToken === "") {
    problems.push("GATEWAY_CLIENT_TOKEN is not set");
  }
  if (problems.length > 0) throw new Error(problems.join("; "));
  return config;
}

function nonEmptyValueOf(
  env: NodeJS.ProcessEnv,
  name: string,
): string | undefined {
  const value = env[name];
  return value === "" ? undefined : value;
}

function wholeNumberOf(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
  problems: string[],
): number {
  const value = nonEmptyValueOf(env, name);
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!/^\d+$/.test(value) || number < min || number > max) {
    problems.push(`${name} must be a whole number from ${min} to ${max}`);
    return fallback;
  }
  return number;
}

function flagOf(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: boolean,
  problems: string[],
): boolean {
  const value = nonEmptyValueOf(env, name);
  if (value === undefined) return fallback;
  if (value === "0") return false;
  if (value === "1") return true;
  problems.push(`${name} must be 0 or 1`);
  return fallback;
}

function logLevelOf(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: LogLevel,
  problems: string[],
): LogLevel {
  const value = nonEmptyValueOf(env, name);
  if (value === undefined) return fallback;
  if (isLogLevel(value)) return value;
  problems.push(`${name} must be one of ${getLogLevels().join(", ")}`);
  return fallback;
}
