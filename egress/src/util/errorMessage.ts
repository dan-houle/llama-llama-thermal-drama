// A caught value's message, since anything can be thrown.
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
