import type { Rule } from './Rule.ts';

// Each allowed host, as a CONNECT must name it, with every rule that lists it.
export type Allowlist = Map<string, Rule[]>;
