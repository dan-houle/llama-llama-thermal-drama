// What was thrown, as text: an Error's message, or anything else as a string.
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
