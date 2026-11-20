// A copy of a record's fields as plain data, which any formatter can write as it likes: a bigint as
// a string, a function or symbol as undefined, an Error by its type, message, stack and own
// properties, a value with toJSON() as what that returns, and "[Circular]" for an object inside
// itself, such as a TLS error's certificate, whose self-signed root is its own issuer.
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

// ancestors are the objects that hold value, from the fields down.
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

  // inside holds the error itself, so a property that refers back to it is caught.
  return toLoggableObject(value instanceof Error ? describeError(value) : value, inside);
}

function describeError(err: Error): Record<string, unknown> {
  // Such as a system error's code and syscall.
  const ownProperties: Record<string, unknown> = { ...err };
  return { type: err.constructor.name, message: err.message, stack: err.stack, ...ownProperties };
}
