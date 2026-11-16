import { execFileSync } from 'node:child_process';

// Runs openssl with the command's words as its arguments, so no argument may hold a space. Throws
// with openssl's error output if it fails.
export function runOpenssl(directory: string, command: string): void {
  execFileSync('openssl', command.split(' '), {
    cwd: directory,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}
