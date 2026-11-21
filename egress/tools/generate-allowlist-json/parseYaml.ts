import { parseDocument } from 'yaml';

// Throws on the first problem, with its line and column. A warning counts, so a tag the parser
// can't resolve can't quietly change a value.
export function parseYaml(yaml: string): unknown {
  const document = parseDocument(yaml);
  const [yamlProblem] = [...document.errors, ...document.warnings];

  if (yamlProblem !== undefined) {
    throw new Error(yamlProblem.message);
  }

  return document.toJS();
}
