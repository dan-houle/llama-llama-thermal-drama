// The tests' address check, in place of isPublicAddress: only the mock
// sites on loopback are allowed.
export function isLoopback(address: string): boolean {
  return address === '127.0.0.1';
}
