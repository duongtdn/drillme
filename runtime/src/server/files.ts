import { execFile } from 'node:child_process';
import { join, normalize, relative } from 'node:path';
import { promisify } from 'node:util';
import type { Course } from '../course/load.js';

const run = promisify(execFile);

/** At most this many paths are offered, so that a huge repository stays quick. */
const MOST = 20_000;

const known = new WeakMap<Course, Promise<string[]>>();

/**
 * The files of the course's repositories, as the learner names them to
 * complete a place: `path` with one repository, `repo/path` with several.
 * Tracked and untracked files git does not ignore; read once per course.
 */
export function repoFiles(course: Course): Promise<string[]> {
  let files = known.get(course);
  if (files === undefined) {
    files = list(course);
    known.set(course, files);
  }
  return files;
}

async function list(course: Course): Promise<string[]> {
  const several = course.state.repos.length > 1;
  const all: string[] = [];
  for (const repo of course.state.repos) {
    const dir = normalize(join(course.root, repo.path));
    if (relative(course.root, dir).startsWith('..')) continue;
    try {
      const { stdout } = await run(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard'],
        { cwd: dir, maxBuffer: 64 * 1024 * 1024 },
      );
      for (const path of stdout.split('\n')) {
        if (path === '' || path.startsWith('drillme/')) continue;
        all.push(several ? `${repo.name}/${path}` : path);
        if (all.length >= MOST) return all;
      }
    } catch {
      // Not a git repository: nothing to offer.
    }
  }
  return all;
}
