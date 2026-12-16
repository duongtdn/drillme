import { execFile } from 'node:child_process';
import { join, normalize } from 'node:path';
import { promisify } from 'node:util';
import type { Course, Lesson } from './load.js';

const run = promisify(execFile);

/** How a repository's code moved since the course was built from it. */
export interface RepoDrift {
  name: string;
  /** The commit the course was built from. */
  from: string;
  /** Commits since. */
  commits: number;
  /** Files changed, added or deleted since, the working tree included. */
  changed: string[];
  deleted: string[];
  /** Files added since. */
  added: string[];
}

/** A map entity whose anchored files changed. */
export interface EntityDrift {
  id: string;
  /** `repo/path` of each anchored file changed. */
  paths: string[];
  /** Anchors whose file is gone: `entity#name`. */
  broken: string[];
}

export interface Drift {
  repos: RepoDrift[];
  entities: EntityDrift[];
  /** Lessons that name a drifted entity, with those entities. */
  lessons: { id: string; file: string; entities: string[] }[];
  qna: { id: string; entities: string[] }[];
  outcomes: string[];
  /** Files added since the build that no entity anchors: the map may lack them. */
  unmapped: string[];
}

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', args, { cwd: dir, maxBuffer: 64 * 1024 * 1024 });
  return stdout;
}

/** The repositories' moves since their recorded commits; one with no commit, or no git, is left out. */
export async function repoDrift(course: Course): Promise<RepoDrift[]> {
  const found: RepoDrift[] = [];
  for (const repo of course.state.repos) {
    if (repo.sha === undefined) continue;
    const dir = normalize(join(course.root, repo.path));
    try {
      const commits = Number((await git(dir, ['rev-list', '--count', `${repo.sha}..HEAD`])).trim());
      const status = await git(dir, ['diff', '--name-status', '--no-renames', repo.sha, '--', '.']);
      const untracked = await git(dir, ['ls-files', '--others', '--exclude-standard']);
      const drift: RepoDrift = {
        name: repo.name,
        from: repo.sha,
        commits,
        changed: [],
        deleted: [],
        added: [],
      };
      const lines = [
        ...status.split('\n').map((line) => line.split('\t')),
        ...untracked.split('\n').map((path) => ['A', path]),
      ];
      for (const [state, path] of lines) {
        if (path === undefined || path === '' || path.startsWith('drillme/')) continue;
        drift.changed.push(path);
        if (state === 'D') drift.deleted.push(path);
        if (state === 'A') drift.added.push(path);
      }
      found.push(drift);
    } catch {
      // Not a git repository, or the commit is gone: nothing to tell.
    }
  }
  return found;
}

/** The map entities a lesson names: in its frontmatter or anywhere in its text. */
function entitiesOf(course: Course, lesson: Lesson): string[] {
  return [...course.entities.keys()].filter(
    (id) =>
      lesson.refs.includes(id) ||
      new RegExp(`(^|[^\\w.-])${id.replaceAll('.', '\\.')}($|[^\\w-])`).test(lesson.body),
  );
}

/** What the code's moves touch in the course, by the map's anchors. No agent. */
export async function courseDrift(course: Course): Promise<Drift> {
  const repos = await repoDrift(course);
  const first = course.state.repos[0]?.name;
  const byRepo = new Map(repos.map((r) => [r.name, r]));
  const entities: EntityDrift[] = [];
  const anchored = new Set<string>();
  for (const entity of course.entities.values()) {
    const paths = new Set<string>();
    const broken: string[] = [];
    for (const [name, anchor] of Object.entries(entity.anchors)) {
      const repo = anchor.repo ?? first ?? '';
      anchored.add(`${repo}/${anchor.path}`);
      const drift = byRepo.get(repo);
      if (drift === undefined) continue;
      if (drift.changed.includes(anchor.path)) paths.add(`${repo}/${anchor.path}`);
      if (drift.deleted.includes(anchor.path)) broken.push(`${entity.id}#${name}`);
    }
    if (paths.size > 0) entities.push({ id: entity.id, paths: [...paths], broken });
  }
  const touched = new Set(entities.map((e) => e.id));
  const lessons = [...course.lessons.values()]
    .map((lesson) => ({
      id: lesson.id,
      file: lesson.file,
      entities: entitiesOf(course, lesson).filter((id) => touched.has(id)),
    }))
    .filter((l) => l.entities.length > 0);
  const qna = course.qna
    .map((q) => ({
      id: q.id,
      entities: [...new Set([...q.refs, ...q.anchors.map((a) => a.split('#')[0] ?? a)])].filter(
        (id) => touched.has(id),
      ),
    }))
    .filter((q) => q.entities.length > 0);
  const outcomes = [
    ...new Set(lessons.flatMap((l) => course.lessons.get(l.id)?.outcomes ?? [])),
  ].sort();
  const unmapped = repos.flatMap((r) =>
    r.added.filter((path) => !anchored.has(`${r.name}/${path}`)).map((path) => `${r.name}/${path}`),
  );
  return { repos, entities, lessons, qna, outcomes, unmapped };
}

const cache = new WeakMap<Course, { at: number; drift: Promise<Drift> }>();

/** The course's drift, read again at most every few seconds: the page asks often. */
export function cachedDrift(course: Course, ms = 10_000): Promise<Drift> {
  const kept = cache.get(course);
  if (kept !== undefined && Date.now() - kept.at < ms) return kept.drift;
  const drift = courseDrift(course);
  cache.set(course, { at: Date.now(), drift });
  return drift;
}
