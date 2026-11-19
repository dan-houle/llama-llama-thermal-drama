import { METHODS } from 'node:http';
import { Type, type Static } from 'typebox';

// Lowercase DNS labels joined by dots, the last starting with a letter: no IP address, port,
// wildcard, trailing dot or single label. Each host goes into the certificate's subjectAltName
// line, so nothing else may get through.
const HOST_NAME: RegExp = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/;

const Host = Type.Refine(
  Type.String(),
  (value) => HOST_NAME.test(value),
  () => 'must be a lowercase host name, such as registry.npmjs.org',
);

// Node's parser accepts only these, in capitals, so any other spelling would never match.
const Method = Type.Refine(
  Type.String(),
  (value) => METHODS.includes(value),
  () => 'must be an HTTP method in capitals, such as GET',
);

// Must compile on its own, so when buildAllowlist anchors it, a stray ")" can't close the group
// and leave part of the pattern unanchored.
const PathPattern = Type.Refine(
  Type.String(),
  isValidRegExp,
  () => 'must be a valid regular expression',
);

const RuleInFile = Type.Object(
  {
    hosts: Type.Array(Host, { minItems: 1 }),
    methods: Type.Array(Method, { minItems: 1 }),
    pathPattern: PathPattern,
  },
  { additionalProperties: false },
);

// An allowlist file, as YAML gives it.
export const AllowlistSchema = Type.Object(
  { rules: Type.Array(RuleInFile, { minItems: 1 }) },
  { additionalProperties: false },
);

export type AllowlistFile = Static<typeof AllowlistSchema>;

function isValidRegExp(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}
