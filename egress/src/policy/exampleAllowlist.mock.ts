import type { Allowlist } from './types/Allowlist.ts';

// allowlists/allowlist.example.yaml as parseAllowlist reads it. parseAllowlist's test checks the two
// match, so the tests of the checks cover the rules users copy.
const readAnyPath = { methods: ['GET', 'HEAD'], pathPattern: /^(?:\/.*)$/ };

export const exampleAllowlist: Allowlist = new Map([
  ['registry.npmjs.org', [readAnyPath]],
  ['raw.githubusercontent.com', [readAnyPath]],
  ['api.github.com', [readAnyPath]],
  [
    'github.com',
    [
      {
        methods: ['GET'],
        pathPattern: /^(?:\/[\w-][\w.-]*\/[\w.-]+\/info\/refs\?service=git-upload-pack)$/,
      },
      { methods: ['POST'], pathPattern: /^(?:\/[\w-][\w.-]*\/[\w.-]+\/git-upload-pack)$/ },
    ],
  ],
]);
