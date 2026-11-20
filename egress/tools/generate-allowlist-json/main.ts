import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml } from './parseYaml.ts';

// Writes allowlists/<name>.json beside each allowlists/<name>.yaml.

// The package's allowlists folder, from tools/generate-allowlist-json/.
const allowlistsFolder = fileURLToPath(new URL('../../allowlists/', import.meta.url));

const yamlFileNames = readdirSync(allowlistsFolder)
  .filter((fileName) => fileName.endsWith('.yaml'))
  .sort();

for (const yamlFileName of yamlFileNames) {
  const jsonFileName = yamlFileName.replace(/\.yaml$/, '.json');

  try {
    const yaml = readFileSync(join(allowlistsFolder, yamlFileName), 'utf8');
    const parsed = parseYaml(yaml);
    const json = JSON.stringify(parsed);
    writeFileSync(join(allowlistsFolder, jsonFileName), json);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`ltd-egress: allowlists/${yamlFileName}: ${message}`);
    process.exit(1);
  }
}
