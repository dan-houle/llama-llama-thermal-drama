// Allows a request whose method is listed and whose request line's target, query included, matches
// the pattern.
export type Rule = {
  methods: string[];
  // Anchored at both ends, with no flags.
  pathPattern: RegExp;
};
