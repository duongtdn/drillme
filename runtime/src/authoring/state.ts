import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { splitFrontmatter, str, strList } from '../course/frontmatter.js';
import { FORMAT } from '../course/load.js';

const run = promisify(execFile);

/** The layers of a course, in the order they are made; each is built on the ones before. */
export const STAGES = ['map', 'outcomes', 'evidence', 'activities', 'build'] as const;
export type StageName = (typeof STAGES)[number];
export const STAGE_STATES = ['pending', 'drafting', 'review', 'approved'] as const;
export type StageState = (typeof STAGE_STATES)[number];

export interface Approval {
  /** When, as an ISO time. */
  at: string;
  /** Who approved it: `maintainer`, `learner`, `verifier`, … */
  by: string;
  /** The hash of the layer's whole content. */
  hash: string;
  /** Each part of the layer, by path (and section), with its hash. */
  files: Record<string, string>;
}

export interface Stage {
  state: StageState;
  approved?: Approval;
  /** Build only: each outcome whose lessons were approved, with the approval. */
  outcomes?: Record<string, Approval>;
}

export type RawState = Record<string, unknown> & {
  stages?: Partial<Record<StageName, Stage>>;
};

export function statePath(root: string): string {
  return join(root, 'drillme', 'state.json');
}

export async function readRawState(root: string): Promise<RawState> {
  const text = await readFile(statePath(root), 'utf8');
  return JSON.parse(text) as RawState;
}

/** Writes `state.json` whole, through a temporary file so a reader never sees half of it. */
export async function writeRawState(root: string, state: RawState): Promise<void> {
  const file = statePath(root);
  const next = `${file}.${process.pid}.tmp`;
  await writeFile(next, `${JSON.stringify(state, null, 2)}\n`);
  await rename(next, file);
}

export function stagesOf(state: RawState): Record<StageName, Stage> {
  const stages = {} as Record<StageName, Stage>;
  for (const name of STAGES) stages[name] = state.stages?.[name] ?? { state: 'pending' };
  return stages;
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

async function filesUnder(folder: string): Promise<string[]> {
  try {
    const entries = await readdir(folder, { withFileTypes: true, recursive: true });
    return entries
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => join(entry.parentPath, entry.name))
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

async function readIfThere(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

const SECTION = /^##\s+(evidence|activities)\s*$/i;

/**
 * Splits an outcome file into its layers: the outcome itself (the
 * frontmatter and the text before the sections), `## Evidence` and
 * `## Activities`. A section runs to the next `## ` heading.
 */
export function outcomeParts(text: string): {
  outcome: string;
  evidence: string;
  activities: string;
} {
  const parts = { outcome: [] as string[], evidence: [] as string[], activities: [] as string[] };
  let current: keyof typeof parts = 'outcome';
  let inFrontmatter = false;
  text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .forEach((line, index) => {
      if (index === 0 && line === '---') inFrontmatter = true;
      else if (inFrontmatter && line === '---') inFrontmatter = false;
      if (!inFrontmatter && index > 0) {
        const section = SECTION.exec(line);
        if (section) current = section[1]?.toLowerCase() === 'evidence' ? 'evidence' : 'activities';
        else if (/^##\s/.test(line)) current = 'outcome';
      }
      parts[current].push(line);
    });
  const join = (lines: string[]) => lines.join('\n').trim();
  return {
    outcome: join(parts.outcome),
    evidence: join(parts.evidence),
    activities: join(parts.activities),
  };
}

/** The lessons each outcome lists, from its frontmatter. */
async function lessonsByOutcome(folder: string): Promise<Map<string, string[]>> {
  const lessons = new Map<string, string[]>();
  for (const file of await filesUnder(join(folder, 'plan', 'outcomes'))) {
    if (!file.endsWith('.md')) continue;
    try {
      const { data } = splitFrontmatter(await readFile(file, 'utf8'));
      const id = str(data.id);
      if (id !== undefined) lessons.set(id, strList(data.lessons));
    } catch {
      // A file that does not parse belongs to no outcome; `drillme course check` says so.
    }
  }
  return lessons;
}

/** The lesson files of the course, by lesson id. */
async function lessonFiles(folder: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const file of await filesUnder(join(folder, 'lessons'))) {
    if (!file.endsWith('.md')) continue;
    try {
      const id = str(splitFrontmatter(await readFile(file, 'utf8')).data.id);
      if (id !== undefined) files.set(id, file);
    } catch {
      // As above.
    }
  }
  return files;
}

/**
 * The content of a layer, as parts with their hashes: what an approval
 * records, and what a later run compares to tell which parts were edited.
 * `outcome` narrows the build layer to one outcome's lessons.
 */
export async function layerParts(
  root: string,
  stage: StageName,
  outcome?: string,
): Promise<Record<string, string>> {
  const folder = join(root, 'drillme');
  const at = (file: string) => relative(folder, file);
  const parts: Record<string, string> = {};
  if (stage === 'map') {
    for (const file of await filesUnder(join(folder, 'map'))) {
      parts[at(file)] = hash(await readFile(file, 'utf8'));
    }
  } else if (stage === 'build') {
    const wanted = await lessonsByOutcome(folder);
    const files = await lessonFiles(folder);
    const ids = outcome === undefined ? [...files.keys()] : (wanted.get(outcome) ?? []);
    for (const id of ids) {
      const file = files.get(id);
      if (file !== undefined) parts[at(file)] = hash(await readFile(file, 'utf8'));
    }
  } else {
    if (stage === 'outcomes') {
      const intent = await readIfThere(join(folder, 'plan', 'intent.md'));
      if (intent !== undefined) parts['plan/intent.md'] = hash(intent);
      for (const file of await filesUnder(join(folder, 'plan', 'tracks'))) {
        parts[at(file)] = hash(await readFile(file, 'utf8'));
      }
    }
    for (const file of await filesUnder(join(folder, 'plan', 'outcomes'))) {
      const part = outcomeParts(await readFile(file, 'utf8'))[
        stage === 'outcomes' ? 'outcome' : stage
      ];
      if (stage === 'outcomes') parts[at(file)] = hash(part);
      else if (part !== '') parts[`${at(file)}#${stage}`] = hash(part);
    }
  }
  return Object.fromEntries(Object.entries(parts).sort(([a], [b]) => a.localeCompare(b)));
}

export function wholeHash(parts: Record<string, string>): string {
  return hash(
    Object.entries(parts)
      .map(([part, value]) => `${part} ${value}`)
      .join('\n'),
  );
}

export interface Change {
  part: string;
  change: 'edited' | 'added' | 'removed';
}

export function compareParts(
  before: Record<string, string>,
  now: Record<string, string>,
): Change[] {
  const changes: Change[] = [];
  for (const [part, value] of Object.entries(now)) {
    if (before[part] === undefined) changes.push({ part, change: 'added' });
    else if (before[part] !== value) changes.push({ part, change: 'edited' });
  }
  for (const part of Object.keys(before)) {
    if (now[part] === undefined) changes.push({ part, change: 'removed' });
  }
  return changes.sort((a, b) => a.part.localeCompare(b.part));
}

export async function approve(root: string, stage: StageName, by: string, outcome?: string) {
  const files = await layerParts(root, stage, outcome);
  const approval: Approval = { at: new Date().toISOString(), by, hash: wholeHash(files), files };
  return approval;
}

/** A git repository's HEAD commit, short; undefined outside git. */
export async function head(dir: string): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', ['rev-parse', '--short', 'HEAD'], { cwd: dir });
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

async function isRepoRoot(dir: string): Promise<boolean> {
  try {
    await stat(join(dir, '.git'));
    return true;
  } catch {
    return false;
  }
}

const SKIP = new Set(['node_modules', 'dist', 'build', 'vendor', 'target']);

/**
 * The repositories of a project: the root when it is one, and every
 * repository of its own below it (a workspace of clones), two levels deep
 * at most.
 */
export async function findRepos(root: string): Promise<{ name: string; path: string }[]> {
  const repos: { name: string; path: string }[] = [];
  if (await isRepoRoot(root)) repos.push({ name: basename(root), path: '.' });
  const walk = async (dir: string, depth: number) => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (await isRepoRoot(path)) repos.push({ name: entry.name, path: relative(root, path) });
      else if (depth < 2) await walk(path, depth + 1);
    }
  };
  await walk(root, 1);
  return repos;
}

/** A new `state.json`: the mode, the repositories with their commits, every stage pending. */
export async function startState(root: string, mode: 'team' | 'solo'): Promise<RawState> {
  const repos = [];
  for (const repo of await findRepos(root)) {
    const sha = await head(join(root, repo.path));
    repos.push(sha === undefined ? repo : { ...repo, sha });
  }
  const stages: Partial<Record<StageName, Stage>> = {};
  for (const name of STAGES) stages[name] = { state: 'pending' };
  return {
    format: FORMAT,
    mode,
    repos,
    stages,
    updatedAt: new Date().toISOString().slice(0, 10),
  };
}

/** Records each repository's commit now: what the map and the lessons were made from. */
export async function refreshCommits(root: string, state: RawState): Promise<void> {
  if (!Array.isArray(state.repos)) return;
  for (const repo of state.repos as { path?: string; sha?: string }[]) {
    const sha = await head(join(root, repo.path ?? '.'));
    if (sha !== undefined) repo.sha = sha;
  }
}
