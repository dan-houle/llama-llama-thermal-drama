import { Value } from 'typebox/value';
import { parseDocument } from 'yaml';
import { AllowlistSchema, type AllowlistFile } from './AllowlistSchema.ts';
import { buildAllowlist } from './buildAllowlist.ts';
import type { Allowlist } from './types/Allowlist.ts';

// Throws on the first problem, saying where it is: a line and column for the YAML, or a path such
// as /rules/0/hosts/1 for the schema. A YAML warning counts, so a tag the parser can't resolve
// can't quietly change a value.
export function parseAllowlist(yaml: string): Allowlist {
  const document = parseDocument(yaml);
  const [yamlProblem] = [...document.errors, ...document.warnings];
  if (yamlProblem !== undefined) {
    throw new Error(yamlProblem.message);
  }

  const allowlistFile: unknown = document.toJS();
  const [error] = Value.Errors(AllowlistSchema, allowlistFile);

  if (error !== undefined) {
    // TypeBox reports a key the schema doesn't name as "schema is false".
    const message = error.keyword === 'boolean' ? 'is not a known key' : error.message;
    throw new Error(`${error.instancePath || 'the allowlist'} ${message}`);
  }

  // With no errors, it has the schema's shape.
  return buildAllowlist(allowlistFile as AllowlistFile);
}
