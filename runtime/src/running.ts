import { readdir, readFile, readlink } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

/**
 * The folder a command line serves, if it is `drillme serve`: node running
 * the script (`drillme`, `drillme.js`) with `serve`, with `--dir` read against
 * the process's own folder. Undefined for any other command.
 */
export function servedFolder(args: string[], cwd: string): string | undefined {
  // Node itself runs it: a wrapper (timeout, nohup, a shell) only names it.
  if (!/^node(js)?\d*$/.test(basename(args[0] ?? ''))) return undefined;
  let script = 1;
  while (args[script]?.startsWith('-')) script++;
  if (!/^drillme(\.js)?$/.test(basename(args[script] ?? ''))) return undefined;
  if (args[script + 1] !== 'serve') return undefined;
  const rest = args.slice(script + 2);
  let dir = '.';
  rest.forEach((arg, i) => {
    if (arg === '--dir' && rest[i + 1] !== undefined) dir = rest[i + 1] as string;
    else if (arg.startsWith('--dir=')) dir = arg.slice('--dir='.length);
  });
  return resolve(cwd, dir);
}

/**
 * The processes of this user that serve the course in `root`: `drillme
 * serve` run for that folder, read from `/proc` (Linux and WSL, where the
 * runtime runs). Never this process, never any other program.
 */
export async function courseServers(root: string): Promise<number[]> {
  const folder = resolve(root);
  let entries: string[];
  try {
    entries = await readdir('/proc');
  } catch {
    return [];
  }
  const found: number[] = [];
  for (const entry of entries) {
    if (!/^\d+$/.test(entry) || Number(entry) === process.pid) continue;
    try {
      const args = (await readFile(`/proc/${entry}/cmdline`, 'utf8')).split('\0').filter(Boolean);
      const cwd = await readlink(`/proc/${entry}/cwd`);
      if (servedFolder(args, cwd) === folder) found.push(Number(entry));
    } catch {
      // Gone, or another user's: not ours to stop.
    }
  }
  return found;
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * Stops the servers of the course in `root`: asked to stop (they close the
 * agent's sessions and the port), then made to after `graceMs`.
 * Returns the processes stopped.
 */
export async function stopCourseServers(root: string, graceMs = 5000): Promise<number[]> {
  const pids = await courseServers(root);
  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
  const until = Date.now() + graceMs;
  while (pids.some(alive) && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 100));
  }
  for (const pid of pids.filter(alive)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
  return pids;
}
