import type { Allowlist } from './types/Allowlist.ts';

// The rules in allowlists/allowlist.example.yaml, as parseAllowlist builds them, so the checks'
// tests cover the rules users copy. No test keeps the two equal: update this with the example.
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
