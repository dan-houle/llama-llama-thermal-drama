export function millisecondsSince(startedAt: number): number {
  return Math.round(performance.now() - startedAt);
}
