import { execFile } from 'node:child_process';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The course's folders that git must not take: they belong to one machine, or to authoring. */
export const PRIVATE = ['.learner', '.work'] as const;

export interface IgnoreResult {
  /** No git around the project: nothing to ignore. */
  noGit?: true;
  /** The course itself is ignored (a repository that ignores by whitelist): it must be let in by hand. */
  courseIgnored?: string;
  /** The file written, and the lines added to it. */
  wrote?: { file: string; lines: string[] };
  /** Folders already ignored. */
  already: string[];
}

async function git(args: string[], cwd: string): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', args, { cwd });
    return stdout.trim();
  } catch {
    return undefined;
  }
}

async function ignored(top: string, path: string): Promise<string | undefined> {
  // `-v` names the rule; exit 1 (not ignored) lands in the catch.
  return git(['check-ignore', '-v', '--no-index', path], top);
}

/**
 * Makes git ignore the course's private folders: in the repository's
 * `.gitignore` for a team course, in `.git/info/exclude` for a solo one (a
 * repository the learner may not own). Writes a file only; commits nothing.
 */
export async function ignorePrivate(root: string, mode: 'team' | 'solo'): Promise<IgnoreResult> {
  const top = await git(['rev-parse', '--show-toplevel'], root);
  if (top === undefined) return { noGit: true, already: [] };
  const course = relative(top, join(root, 'drillme')).split(sep).join('/');
  if (course.startsWith('..') || isAbsolute(course)) return { noGit: true, already: [] };

  const result: IgnoreResult = { already: [] };
  const courseRule = await ignored(top, `${course}/state.json`);
  if (courseRule !== undefined && mode === 'team') result.courseIgnored = courseRule;

  const lines: string[] = [];
  for (const folder of PRIVATE) {
    if ((await ignored(top, `${course}/${folder}/x`)) !== undefined)
      result.already.push(`${course}/${folder}/`);
    else lines.push(`/${course}/${folder}/`);
  }
  if (lines.length === 0) return result;

  let file: string;
  if (mode === 'team') {
    file = join(top, '.gitignore');
  } else {
    const path =
      (await git(['rev-parse', '--git-path', 'info/exclude'], top)) ?? '.git/info/exclude';
    file = isAbsolute(path) ? path : join(top, path);
    await mkdir(dirname(file), { recursive: true });
  }
  let before = '';
  try {
    before = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const lead = before === '' || before.endsWith('\n') ? '' : '\n';
  await appendFile(
    file,
    `${lead}# drillme: the learner's own and authoring's working files\n${lines.join('\n')}\n`,
  );
  result.wrote = { file: relative(root, file) || file, lines };
  return result;
}
