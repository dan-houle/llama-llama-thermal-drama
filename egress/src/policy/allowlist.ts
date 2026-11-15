import type { Rule } from './types/Rule.ts';

// Deny by default: a CONNECT reaches only these hosts, and the proxy's certificate names only
// them. Names match exactly, so a different case or a trailing dot is refused too. A request in a
// tunnel goes only if one of its host's rules allows it, so reading a public package or repo
// doesn't bring writing to it. The agent learns these hosts from
// agent/claude-sandbox.example/rules/sandbox.md, so keep that file in step.
export const allowlist = new Map<string, Rule[]>([
  // Installs. npm publish is a PUT, so it's refused.
  ['registry.npmjs.org', [{ methods: ['GET', 'HEAD'], path: /^\/.*$/ }]],
  // The two requests of git clone and git fetch. git push uses git-receive-pack, so it's refused.
  // An owner name can't start with a dot, so it can't be "..". A repository name can, as in
  // .github, and a ".." there only shortens the path to /git-upload-pack or /info/refs, both reads.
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
