// Allows a request whose method is listed and whose request line's target, query included, matches
// the path.
export type Rule = {
  methods: string[];
  path: RegExp; // ^ and $ at the ends, any | inside a group so both anchors apply, and no flags
};
