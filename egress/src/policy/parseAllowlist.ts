import { Value } from 'typebox/value';
import { AllowlistSchema } from './AllowlistSchema.ts';
import { buildAllowlist } from './buildAllowlist.ts';
import type { Allowlist } from './types/Allowlist.ts';

export function parseAllowlist(json: string): Allowlist {
  const allowlistFile: unknown = JSON.parse(json);

  if (!Value.Check(AllowlistSchema, allowlistFile)) {
    const [error] = Value.Errors(AllowlistSchema, allowlistFile);
    // TypeBox reports a key the schema doesn't name as "schema is false".
    const message = error?.keyword === 'boolean' ? 'is not a known key' : error?.message;
    throw new Error(`${error?.instancePath || 'the allowlist'} ${message}`);
  }

  return buildAllowlist(allowlistFile);
}
