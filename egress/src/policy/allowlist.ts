import type { Rule } from './types/Rule.ts';

// Names match exactly, so a different case or a trailing dot is refused. The agent learns these
// hosts from agent/claude-sandbox.example/rules/sandbox.md, so keep that file in step.
export const allowlist = new Map<string, Rule[]>([
  // Installs. npm publish is a PUT, so it's refused.
  ['registry.npmjs.org', [{ methods: ['GET', 'HEAD'], pathPattern: /^\/.*$/ }]],
  // The two requests of git clone and git fetch. git push uses git-receive-pack, so it's refused.
  // An owner can't start with a dot, so it can't be "..". A repository can, as .github does, and a
  // ".." there only shortens the path to /git-upload-pack or /info/refs, both reads.
  [
    'github.com',
    [
      {
        methods: ['GET'],
        pathPattern: /^\/[\w-][\w.-]*\/[\w.-]+\/info\/refs\?service=git-upload-pack$/,
      },
      { methods: ['POST'], pathPattern: /^\/[\w-][\w.-]*\/[\w.-]+\/git-upload-pack$/ },
    ],
  ],
  // Single files from public repos.
  ['raw.githubusercontent.com', [{ methods: ['GET', 'HEAD'], pathPattern: /^\/.*$/ }]],
  // Issues, pull requests and other reads.
  ['api.github.com', [{ methods: ['GET', 'HEAD'], pathPattern: /^\/.*$/ }]],
]);
