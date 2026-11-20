// A copy of the fields with "[Redacted]" for the value of each key in keys, at any depth. The fields
// are plain data from toLoggable, so the walk meets no cycles.
export function redactKeys({
  fields,
  keys,
}: {
  fields: Record<string, unknown>;
  keys: string[];
}): Record<string, unknown> {
  return redactObject(fields, new Set(keys));
}

function redactObject(object: object, keys: Set<string>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(object)) {
    copy[key] = keys.has(key) && value !== undefined ? '[Redacted]' : redactValue(value, keys);
  }

  return copy;
}

function redactValue(value: unknown, keys: Set<string>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, keys));
  }

  if (typeof value === 'object' && value !== null) {
    return redactObject(value, keys);
  }

  return value;
}
