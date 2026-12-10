import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';

export function shellPath(name) {
  if (process.platform !== 'win32') return name;
  const sh = execFileSync('git', ['var', 'GIT_SHELL_PATH'], { encoding: 'utf8' }).trim();
  return name === 'sh' ? sh : join(dirname(sh), name + '.exe');
}
