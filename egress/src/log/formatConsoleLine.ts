import type { LogRecord } from './types/LogRecord.ts';

// Control characters, including the escape that starts a terminal sequence, and Unicode's line and
// paragraph separators, so a value from a client or a site can't drive the terminal or split a line.
const UNSAFE_CHARACTERS = /[\p{Cc}\u2028\u2029]/gu;

// The time, level and message, then each field that holds a string, number or boolean as
// key=value. Objects and arrays, such as headers, a body sample or an error, are left out, so the
// line stays short and carries little of what a client sent. A plain word is written as is, and
// any other value as JSON, so a value with spaces, quotes or an equals sign can't be read as
// another field.
export function formatConsoleLine({ level, time, message, fields }: LogRecord): string {
  const parts = [time.toISOString(), level.toUpperCase().padEnd(5), message];

  for (const [key, value] of Object.entries(fields)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      parts.push(`${key}=${formatValue(value)}`);
    }
  }

  return escapeUnsafeCharacters(parts.join(' ')) + '\n';
}

function formatValue(value: string | number | boolean): string {
  if (typeof value === 'string' && isPlainWord(value)) {
    return value;
  }

  return JSON.stringify(value);
}

// Printable ASCII without spaces, quotes, backslashes or equals signs.
function isPlainWord(value: string): boolean {
  return /^[\x21-\x7e]+$/.test(value) && !/["=\\]/.test(value);
}

function escapeUnsafeCharacters(text: string): string {
  return text.replace(
    UNSAFE_CHARACTERS,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}
