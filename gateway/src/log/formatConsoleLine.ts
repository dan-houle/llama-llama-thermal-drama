import type { LogRecord } from './types/LogRecord.ts';

// So a value from a client or site can't drive the terminal or split the line.
const UNSAFE_CHARACTERS = /[\p{Cc}\u2028\u2029]/gu;

// Objects and arrays, such as headers or a body sample, are left out, keeping the line short and
// most client data out of the terminal. A value that isn't a plain word is written as JSON, so it
// can't pass for another field.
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
