import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Mode } from '../shared/types.js';
import {
  type Document,
  FrontmatterError,
  num,
  splitFrontmatter,
  str,
  strList,
} from './frontmatter.js';

/** The newest course format this runtime reads; it reads every older one. */
export const FORMAT = 1;

export interface Anchor {
  /** The repository's name, as `state.json` lists it; the first repository when left out. */
  repo?: string;
  path: string;
  symbol?: string;
  marker?: string;
  sha?: string;
}

export interface Relation {
  to: string;
  relation: string;
}

export interface MapEntity {
  id: string;
  kind: string;
  title: string;
  anchors: Record<string, Anchor>;
  relates: Relation[];
  provenance: 'derived' | 'asserted';
  file: string;
}

export interface Outcome {
  id: string;
  title: string;
  depends: string[];
  refs: string[];
  lessons: string[];
  /** `kind: orientation`: the picture a track opens with, the parts and how they relate. */
  orientation: boolean;
  /** Its `## Evidence` section: the understanding target, for the dialogue. */
  evidence: string;
}

export interface Track {
  id: string;
  title: string;
  for: string;
  minutes?: number;
  /** Tracks are listed by `order`, then by file name. */
  order?: number;
  groups: { title: string; outcomes: string[] }[];
}

export interface LessonChange {
  /** The day, YYYY-MM-DD. */
  at: string;
  what: string;
}

export interface Lesson {
  id: string;
  title: string;
  outcomes: string[];
  refs: string[];
  minutes?: number;
  body: string;
  version: string;
  file: string;
  /** What changed for a learner, newest first: written by update. */
  changes: LessonChange[];
}

export interface Qna {
  id: string;
  question: string;
  refs: string[];
  /** The code its answer rests on, `entity#symbol`, when it was harvested. */
  anchors: string[];
  body: string;
}

export interface Repo {
  name: string;
  /** Relative to the project's root. */
  path: string;
  sha?: string;
  readOnly: boolean;
}

export interface CourseState {
  format: number;
  mode: Mode;
  repos: Repo[];
  building?: string;
  updatedAt?: string;
}

export interface Course {
  /** The project's root: the folder that holds `drillme/`, where the agent works. */
  root: string;
  /** The course folder, `<root>/drillme`. */
  folder: string;
  state: CourseState;
  project: string;
  title: string;
  summary: string;
  entities: Map<string, MapEntity>;
  outcomes: Map<string, Outcome>;
  tracks: Track[];
  lessons: Map<string, Lesson>;
  qna: Qna[];
  /** What is wrong with the folder, in words for whoever maintains the course. */
  problems: string[];
}

/** A lesson's `changes`: `{ at, what }` entries, the day as YYYY-MM-DD, newest first. */
function changesOf(value: unknown): LessonChange[] {
  if (!Array.isArray(value)) return [];
  const changes: LessonChange[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { at, what } = entry as { at?: unknown; what?: unknown };
    const day =
      at instanceof Date
        ? at.toISOString().slice(0, 10)
        : typeof at === 'string'
          ? at.slice(0, 10)
          : undefined;
    if (day === undefined || typeof what !== 'string' || what.trim() === '') continue;
    changes.push({ at: day, what: what.trim() });
  }
  return changes.sort((a, b) => b.at.localeCompare(a.at));
}

/** The text of a `## Name` section, up to the next heading of its level. */
export function sectionOf(body: string, name: string): string {
  const lines = body.split('\n');
  const start = lines.findIndex((line) => line.trim().toLowerCase() === `## ${name.toLowerCase()}`);
  if (start < 0) return '';
  const end = lines.findIndex((line, index) => index > start && /^##?\s/.test(line));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join('\n')
    .trim();
}

export class CourseFormatTooNew extends Error {
  constructor(readonly format: number) {
    super(`The course has format ${format}; this drillme reads up to ${FORMAT}.`);
  }
}

export class NoCourse extends Error {
  constructor(readonly folder: string) {
    super(`No course in ${folder}: there is no drillme/state.json.`);
  }
}

async function markdownFiles(folder: string): Promise<string[]> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await readdir(folder, { withFileTypes: true, recursive: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

function parseAnchor(value: unknown): Anchor | undefined {
  if (typeof value === 'string') {
    const [path, symbol] = value.split('#', 2);
    if (path === undefined || path === '') return undefined;
    return symbol === undefined ? { path } : { path, symbol };
  }
  if (value === null || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const raw = str(data.path);
  if (raw === undefined) return undefined;
  const [path = raw, inlineSymbol] = raw.split('#', 2);
  const anchor: Anchor = { path };
  const repo = str(data.repo);
  const symbol = str(data.symbol) ?? inlineSymbol;
  const marker = str(data.marker);
  const sha = str(data.sha);
  if (repo !== undefined) anchor.repo = repo;
  if (symbol !== undefined) anchor.symbol = symbol;
  if (marker !== undefined) anchor.marker = marker;
  if (sha !== undefined) anchor.sha = sha;
  return anchor;
}

function parseAnchors(value: unknown): Record<string, Anchor> {
  const anchors: Record<string, Anchor> = {};
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      const anchor = parseAnchor(item);
      const name =
        item !== null && typeof item === 'object'
          ? str((item as Record<string, unknown>).name)
          : undefined;
      if (anchor !== undefined) anchors[name ?? String(index)] = anchor;
    });
  } else if (value !== null && typeof value === 'object') {
    for (const [name, item] of Object.entries(value)) {
      const anchor = parseAnchor(item);
      if (anchor !== undefined) anchors[name] = anchor;
    }
  }
  return anchors;
}

function parseRelates(value: unknown): Relation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): Relation[] => {
    if (item === null || typeof item !== 'object') return [];
    const data = item as Record<string, unknown>;
    const to = str(data.to);
    if (to === undefined) return [];
    return [{ to, relation: str(data.relation) ?? str(data.as) ?? '' }];
  });
}

function firstHeading(body: string): string | undefined {
  return /^#{1,3}\s+(.+)$/m.exec(body)?.[1]?.trim();
}

async function readState(folder: string, problems: string[]): Promise<CourseState> {
  let text: string;
  try {
    text = await readFile(join(folder, 'state.json'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new NoCourse(folder);
    throw error;
  }
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    problems.push(`state.json is not valid JSON (${error.message}); read as an empty state.`);
  }
  const format = num(data.format) ?? 1;
  if (format > FORMAT) throw new CourseFormatTooNew(format);
  const mode: Mode = data.mode === 'solo' ? 'solo' : 'team';
  if (data.mode !== 'team' && data.mode !== 'solo') {
    problems.push('state.json: `mode` is neither "team" nor "solo"; read as "team".');
  }
  const repos: Repo[] = Array.isArray(data.repos)
    ? data.repos.flatMap((item): Repo[] => {
        if (item === null || typeof item !== 'object') return [];
        const repo = item as Record<string, unknown>;
        const name = str(repo.name);
        if (name === undefined) return [];
        const entry: Repo = { name, path: str(repo.path) ?? '.', readOnly: repo.readOnly === true };
        const sha = str(repo.sha);
        if (sha !== undefined) entry.sha = sha;
        return [entry];
      })
    : [];
  if (repos.length === 0) {
    problems.push('state.json lists no repository; the project root is read as one.');
    repos.push({ name: 'project', path: '.', readOnly: false });
  }
  const state: CourseState = { format, mode, repos };
  const building = str(data.building);
  const updatedAt = str(data.updatedAt);
  if (building !== undefined) state.building = building;
  if (updatedAt !== undefined) state.updatedAt = updatedAt;
  return state;
}

/**
 * Reads the course in `<root>/drillme`. A file that does not fit is skipped
 * or read as far as it goes, and what is wrong is listed in `problems`:
 * reading never stops for a fault in one file.
 */
export async function loadCourse(root: string): Promise<Course> {
  const folder = join(root, 'drillme');
  const problems: string[] = [];
  const state = await readState(folder, problems);
  const where = (file: string) => relative(folder, file);
  /** A file's frontmatter and body, or undefined, with the problem listed, when it does not parse. */
  const read = async (file: string): Promise<(Document & { text: string }) | undefined> => {
    const text = await readFile(file, 'utf8');
    try {
      return { ...splitFrontmatter(text), text };
    } catch (error) {
      if (!(error instanceof FrontmatterError)) throw error;
      problems.push(`${where(file)}: ${error.message}; skipped.`);
      return undefined;
    }
  };

  let project = '';
  let title = '';
  let summary = '';
  try {
    const index = (await read(join(folder, 'map', 'index.md'))) ?? {
      data: {} as Record<string, unknown>,
      body: '',
    };
    project = str(index.data.project) ?? '';
    title = str(index.data.title) ?? firstHeading(index.body) ?? '';
    summary = str(index.data.summary) ?? '';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    problems.push('map/index.md is missing.');
  }
  if (project === '') project = state.repos.length === 1 ? (state.repos[0]?.name ?? '') : '';
  if (project === '') project = root.split('/').filter(Boolean).pop() ?? 'project';
  if (title === '') title = `Learn to work in ${project}`;

  const seen = new Map<string, string>();
  const claim = (id: string | undefined, file: string): id is string => {
    if (id === undefined || id === '') {
      problems.push(`${where(file)}: no \`id\` in its frontmatter; skipped.`);
      return false;
    }
    const earlier = seen.get(id);
    if (earlier !== undefined) {
      problems.push(`${where(file)}: the id ${id} is already used by ${earlier}; skipped.`);
      return false;
    }
    seen.set(id, where(file));
    return true;
  };

  const entities = new Map<string, MapEntity>();
  for (const file of await markdownFiles(join(folder, 'map'))) {
    if (file === join(folder, 'map', 'index.md')) continue;
    const doc = await read(file);
    if (doc === undefined) continue;
    const { data } = doc;
    const id = str(data.id);
    if (!claim(id, file)) continue;
    entities.set(id, {
      id,
      kind: str(data.kind) ?? '',
      title: str(data.title) ?? id,
      anchors: parseAnchors(data.anchors),
      relates: parseRelates(data.relates),
      provenance: data.provenance === 'asserted' ? 'asserted' : 'derived',
      file: where(file),
    });
  }

  const outcomes = new Map<string, Outcome>();
  for (const file of await markdownFiles(join(folder, 'plan', 'outcomes'))) {
    const doc = await read(file);
    if (doc === undefined) continue;
    const { data, body } = doc;
    const id = str(data.id);
    if (!claim(id, file)) continue;
    outcomes.set(id, {
      id,
      title: str(data.title) ?? firstHeading(body) ?? id,
      depends: strList(data.depends),
      refs: strList(data.refs),
      lessons: strList(data.lessons),
      orientation: str(data.kind) === 'orientation',
      evidence: sectionOf(body, 'Evidence'),
    });
  }

  const tracks: Track[] = [];
  for (const file of await markdownFiles(join(folder, 'plan', 'tracks'))) {
    const doc = await read(file);
    if (doc === undefined) continue;
    const { data, body } = doc;
    const id = str(data.id);
    if (!claim(id, file)) continue;
    const groups = Array.isArray(data.groups)
      ? data.groups.flatMap((group) => {
          if (group === null || typeof group !== 'object') return [];
          const g = group as Record<string, unknown>;
          return [{ title: str(g.title) ?? '', outcomes: strList(g.outcomes) }];
        })
      : [];
    if (groups.length === 0) problems.push(`${where(file)}: the track has no groups.`);
    const track: Track = {
      id,
      title: str(data.title) ?? firstHeading(body) ?? id,
      for: str(data.for) ?? '',
      groups,
    };
    const minutes = num(data.minutes);
    const order = num(data.order);
    if (minutes !== undefined) track.minutes = minutes;
    if (order !== undefined) track.order = order;
    tracks.push(track);
  }
  tracks.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const lessons = new Map<string, Lesson>();
  for (const file of await markdownFiles(join(folder, 'lessons'))) {
    const doc = await read(file);
    if (doc === undefined) continue;
    const { data, body, text } = doc;
    const id = str(data.id);
    if (!claim(id, file)) continue;
    const lesson: Lesson = {
      id,
      title: str(data.title) ?? firstHeading(body) ?? id,
      outcomes: strList(data.outcomes),
      refs: strList(data.refs),
      body,
      version: createHash('sha256').update(text).digest('hex').slice(0, 16),
      file: where(file),
      changes: changesOf(data.changes),
    };
    const minutes = num(data.minutes);
    if (minutes !== undefined) lesson.minutes = minutes;
    lessons.set(id, lesson);
  }

  const qna: Qna[] = [];
  for (const file of await markdownFiles(join(folder, 'qna'))) {
    const doc = await read(file);
    if (doc === undefined) continue;
    const { data, body } = doc;
    const id = str(data.id);
    if (!claim(id, file)) continue;
    const question = str(data.question);
    if (question === undefined) {
      problems.push(`${where(file)}: no \`question\`; skipped.`);
      continue;
    }
    qna.push({ id, question, refs: strList(data.refs), anchors: strList(data.anchors), body });
  }

  // References that lead nowhere.
  const known = (id: string) => entities.has(id) || outcomes.has(id) || lessons.has(id);
  for (const track of tracks) {
    for (const group of track.groups) {
      for (const outcome of group.outcomes) {
        if (!outcomes.has(outcome)) {
          problems.push(`Track ${track.id}: the outcome ${outcome} does not exist.`);
        }
      }
    }
  }
  for (const outcome of outcomes.values()) {
    for (const ref of [...outcome.refs, ...outcome.depends]) {
      if (!known(ref)) problems.push(`Outcome ${outcome.id}: ${ref} does not exist.`);
    }
  }
  for (const lesson of lessons.values()) {
    for (const ref of lesson.refs) {
      if (!known(ref)) problems.push(`Lesson ${lesson.id}: the reference ${ref} does not exist.`);
    }
    for (const outcome of lesson.outcomes) {
      const owner = outcomes.get(outcome);
      if (owner === undefined) {
        problems.push(`Lesson ${lesson.id}: the outcome ${outcome} does not exist.`);
      } else if (!owner.lessons.includes(lesson.id)) {
        problems.push(
          `Lesson ${lesson.id} serves ${outcome}, which does not list it in its \`lessons\`.`,
        );
      }
    }
  }
  for (const entity of entities.values()) {
    for (const relation of entity.relates) {
      if (!entities.has(relation.to)) {
        problems.push(`Map entity ${entity.id}: relates to ${relation.to}, which does not exist.`);
      }
    }
    for (const [name, anchor] of Object.entries(entity.anchors)) {
      if (anchor.repo !== undefined && !state.repos.some((repo) => repo.name === anchor.repo)) {
        problems.push(`Map entity ${entity.id}: anchor ${name} names an unknown repository.`);
      }
    }
  }

  return {
    root,
    folder,
    state,
    project,
    title,
    summary,
    entities,
    outcomes,
    tracks,
    lessons,
    qna,
    problems,
  };
}
