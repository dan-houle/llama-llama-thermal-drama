import { Value } from "typebox/value";
import { ConfigSchema, type Config } from "./ConfigSchema.ts";
import { defaults } from "./defaults.ts";

/**
 * Resolve config from env vars and defaults.
 */
export function resolveConfig(
  env: Readonly<Record<string, string | undefined>>,
): Config {
  const [error] = Value.Errors(ConfigSchema, env);
  if (error !== undefined) {
    throw new Error(`${error.instancePath.slice(1)} ${error.message}`);
  }
  return { ...defaults, ...Value.Decode(ConfigSchema, env) };
}
