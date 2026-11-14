import type { Rule } from './types/Rule.ts';

// Deny by default: a CONNECT reaches only these hosts, and the proxy's certificate names only
// them. Names match exactly, so a different case or a trailing dot is refused too. A request in a
// tunnel goes only if one of its host's rules allows it, so reading a public package or repo
// doesn't bring writing to it.
export const allowlist: ReadonlyMap<string, readonly Rule[]> = new Map<string, readonly Rule[]>([
  // Installs, not npm publish.
  ['registry.npmjs.org', [{ methods: ['GET', 'HEAD'], path: /^\/.*$/ }]],
  // git clone and git fetch, not git push, which uses git-receive-pack. An owner name can't start
  // with a dot, so it can't be "..". A repository name can, as in .github, and a ".." there only
  // shortens the path to /git-upload-pack or /info/refs, which still read.
  [
    'github.com',
    [
      {
        methods: ['GET'],
        path: /^\/[\w-][\w.-]*\/[\w.-]+\/info\/refs\?service=git-upload-pack$/,
      },
      { methods: ['POST'], path: /^\/[\w-][\w.-]*\/[\w.-]+\/git-upload-pack$/ },
    ],
  ],
  // Single files from public repos.
  ['raw.githubusercontent.com', [{ methods: ['GET', 'HEAD'], path: /^\/.*$/ }]],
  // Issues, pull requests and other reads.
  ['api.github.com', [{ methods: ['GET', 'HEAD'], path: /^\/.*$/ }]],
]);
