// A request in a tunnel to an allowed host goes if its method is listed and its request line's
// target, query included, matches the path pattern.
export type Rule = {
  methods: string[];
  path: RegExp; // ^ and $ at the ends, any | inside a group so both anchors apply, and no flags
};
