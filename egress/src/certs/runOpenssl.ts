import { execFileSync } from 'node:child_process';

// Throws with openssl's error output if it fails.
export function runOpenssl(directory: string, args: string[]): void {
  execFileSync('openssl', args, { cwd: directory, stdio: ['ignore', 'ignore', 'pipe'] });
}
