// The fields as plain data that any formatter can write. Cycles are real: a TLS error's
// self-signed certificate is its own issuer.
export function toLoggable(fields: Record<string, unknown>): Record<string, unknown> {
  return toLoggableObject(fields, [fields]);
}

function toLoggableObject(object: object, ancestors: object[]): Record<string, unknown> {
  const copy: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(object)) {
    copy[key] = toLoggableValue(value, ancestors);
  }

  return copy;
}

// ancestors: the objects that hold value.
function toLoggableValue(value: unknown, ancestors: object[]): unknown {
  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'function' || typeof value === 'symbol') {
    return undefined;
  }

  if (typeof value !== 'object' || value === null) {
    return value;
  }

  if (ancestors.includes(value)) {
    return '[Circular]';
  }

  const inside = [...ancestors, value];

  if ('toJSON' in value && typeof value.toJSON === 'function') {
    return toLoggableValue(value.toJSON(), inside);
  }

  if (Array.isArray(value)) {
    return value.map((item) => toLoggableValue(item, inside));
  }

  // inside holds the original error, so a reference back to it is caught.
  return toLoggableObject(value instanceof Error ? describeError(value) : value, inside);
}

function describeError(err: Error): Record<string, unknown> {
  const ownProperties: Record<string, unknown> = { ...err };
  return { type: err.constructor.name, message: err.message, stack: err.stack, ...ownProperties };
}
