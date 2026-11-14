// Whole milliseconds since a time from performance.now().
export function millisecondsSince(startedAt: number): number {
  return Math.round(performance.now() - startedAt);
}
