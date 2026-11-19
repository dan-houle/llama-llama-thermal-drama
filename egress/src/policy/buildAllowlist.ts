import type { AllowlistFile } from './AllowlistSchema.ts';
import type { Allowlist } from './types/Allowlist.ts';
import type { Rule } from './types/Rule.ts';

// Gives each host every rule that lists it, in the file's order, with each pattern anchored so it
// must match the whole request target.
export function buildAllowlist(allowlistFile: AllowlistFile): Allowlist {
  const rulesByHost = new Map<string, Rule[]>();
  for (const { hosts, methods, pathPattern } of allowlistFile.rules) {
    const rule = { methods, pathPattern: new RegExp(`^(?:${pathPattern})$`) };

    for (const host of hosts) {
      rulesByHost.set(host, [...(rulesByHost.get(host) ?? []), rule]);
    }
  }

  return rulesByHost;
}
