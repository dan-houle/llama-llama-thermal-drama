// One rule of a host in allowlist.json, parsed.
export type Rule = {
  methods: ReadonlySet<string>;
  // Matched against the whole request target, query string included. null
  // allows any path.
  path: RegExp | null;
};
