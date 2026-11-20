import { test } from 'node:test';
import { parseYaml } from './parseYaml.ts';

// The forms an allowlist uses. The snapshots are in parseYaml.test.ts.snapshot;
// `pnpm test:update-snapshots` rewrites them.
const supportedYaml = {
  'block and flow lists, with comments': String.raw`
# The allowlist.
rules:
  - hosts: [registry.npmjs.org, api.github.com] # Reads only.
    methods: [GET, HEAD]
    pathPattern: '/.*'
  - hosts:
      - github.com
    methods:
      - POST
    pathPattern: '/[\w-][\w.-]*/[\w.-]+/git-upload-pack'
`,
  'patterns in single quotes, double quotes and none': String.raw`
singleQuoted: '/refs\?service=x'
doubleQuoted: "/refs\\?service=x"
plain: /refs
`,
  'an empty list of rules': String.raw`
rules: []
`,
};

for (const [name, yaml] of Object.entries(supportedYaml)) {
  test(`reads ${name}`, (t) => {
    t.assert.snapshot(parseYaml(yaml));
  });
}
