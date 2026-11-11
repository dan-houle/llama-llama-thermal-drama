import { Value } from 'typebox/value';
import { ConfigSchema, type Config } from './ConfigSchema.ts';
import { defaults } from './defaults.ts';

// Throws on the first invalid variable, naming it but not its value.
export function resolveConfig(env: Record<string, string | undefined>): Config {
  const [error] = Value.Errors(ConfigSchema, env);
  if (error?.keyword === 'required') {
    throw new Error(`${error.params.requiredProperties.join(', ')} must be set`);
  }
  if (error !== undefined) {
    throw new Error(`${error.instancePath.slice(1)} ${error.message}`);
  }
  return { ...defaults, ...Value.Decode(ConfigSchema, env) };
}
