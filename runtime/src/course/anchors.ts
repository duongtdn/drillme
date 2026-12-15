import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, normalize, relative } from 'node:path';
import { promisify } from 'node:util';
import type { Anchor, Course, Repo } from './load.js';

const run = promisify(execFile);

/** The most lines a code stop shows; past it the stop is cut and says so. */
export const MOST_LINES = 60;
/** Lines a marker shows when its paragraph does not end sooner. */
const MARKER_LINES = 12;

export interface Span {
  /** First line, from 1. */
  start: number;
  /** Last line, included. */
  end: number;
}

export interface ResolvedAnchor {
  repo: Repo;
  path: string;
  lines: string[];
  start: number;
  truncated: boolean;
  source: 'live' | 'built';
  commit?: string;
}

export class AnchorProblem extends Error {}

/** Finds an entity's anchor from `entity#name`, or `entity` alone for its first anchor. */
export function findAnchor(course: Course, ref: string): Anchor {
  const [entityId = '', name] = ref.split('#', 2);
  const entity = course.entities.get(entityId);
  if (entity === undefined) throw new AnchorProblem(`No map entity ${entityId}.`);
  const anchors = Object.entries(entity.anchors);
  if (anchors.length === 0) throw new AnchorProblem(`The map entity ${entityId} has no anchor.`);
  const found = name === undefined ? anchors[0] : anchors.find(([key]) => key === name);
  if (found === undefined)
    throw new AnchorProblem(`The map entity ${entityId} has no anchor ${name}.`);
  return found[1];
}

export function repoOf(course: Course, anchor: Anchor): Repo {
  const repo =
    anchor.repo === undefined
      ? course.state.repos[0]
      : course.state.repos.find((candidate) => candidate.name === anchor.repo);
  if (repo === undefined) throw new AnchorProblem(`No repository ${anchor.repo ?? ''}.`);
  return repo;
}

/** The file's path inside the repository, refusing one that leaves it. */
function insideRepo(repoDir: string, path: string): string {
  const full = normalize(join(repoDir, path));
  const rest = relative(repoDir, full);
  if (rest.startsWith('..') || isAbsolute(rest)) {
    throw new AnchorProblem(`The path ${path} leaves its repository.`);
  }
  return full;
}

export async function headCommit(dir: string): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', ['rev-parse', '--short', 'HEAD'], { cwd: dir });
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

async function fileAt(dir: string, sha: string, path: string): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', ['show', `${sha}:${path}`], {
      cwd: dir,
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout;
  } catch {
    return undefined;
  }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The line a symbol is defined on, in most languages; -1 when none. */
function definitionLine(lines: string[], name: string, from = 0, to = lines.length): number {
  const n = escapeRegExp(name);
  const patterns = [
    // function f, class C, def f, fn f, func f, interface I, type T, struct S, enum E, trait T, …
    new RegExp(
      `^\\s*(?:export\\s+)?(?:default\\s+)?(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?(?:abstract\\s+)?(?:function\\*?|class|def|fn|func|interface|type|struct|enum|trait|impl|module|object|record|protocol|const|let|var|val)\\s+${n}\\b`,
    ),
    // func (r *T) Name(  (Go methods)
    new RegExp(`^\\s*func\\s+\\([^)]*\\)\\s+${n}\\s*\\(`),
    // name = (…) => / name: function / name = function
    new RegExp(
      `^\\s*(?:export\\s+)?(?:const\\s+|let\\s+|var\\s+)?${n}\\s*[:=]\\s*(?:async\\s+)?(?:function|\\(|[A-Za-z_$][\\w$]*\\s*=>)`,
    ),
    // a method: name(…) {   or   async name(…) {
    new RegExp(
      `^\\s*(?:(?:public|private|protected|static|readonly|override|async|get|set)\\s+)*${n}\\s*(?:<[^>]*>)?\\(`,
    ),
    // a Markdown heading
    new RegExp(`^#{1,6}\\s+${n}\\s*$`),
    // a YAML or TOML key
    new RegExp(`^\\s*(?:\\[)?["']?${n}["']?\\s*(?::|\\]|=)`),
  ];
  for (const pattern of patterns) {
    for (let i = from; i < to; i += 1) {
      if (pattern.test(lines[i] ?? '')) return i;
    }
  }
  return -1;
}

const indentOf = (line: string) => /^\s*/.exec(line)?.[0].length ?? 0;

/** The extent of the block that starts at `start`: braces, indentation or a Markdown section. */
function blockFrom(lines: string[], start: number): Span {
  const first = lines[start] ?? '';
  const heading = /^(#{1,6})\s/.exec(first);
  if (heading !== null) {
    const level = heading[1]?.length ?? 1;
    let end = start + 1;
    let fenced = false;
    for (; end < lines.length; end += 1) {
      const line = lines[end] ?? '';
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      const next = /^(#{1,6})\s/.exec(line);
      if (!fenced && next !== null && (next[1]?.length ?? 1) <= level) break;
    }
    return { start: start + 1, end };
  }
  // Braces: from the first `{` on or after the start, to its match.
  let depth = 0;
  let opened = false;
  for (let i = start; i < lines.length && i < start + 400; i += 1) {
    const line = (lines[i] ?? '')
      .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""')
      .replace(/\/\/.*$/, '');
    for (const char of line) {
      if (char === '{') {
        depth += 1;
        opened = true;
      } else if (char === '}') {
        depth -= 1;
      }
    }
    if (opened && depth <= 0) return { start: start + 1, end: i + 1 };
    if (!opened && i > start + 3) break;
  }
  // Indentation (Python, YAML): the lines indented deeper than the first.
  const base = indentOf(first);
  let end = start;
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (line.trim() === '') continue;
    if (indentOf(line) <= base) break;
    end = i;
  }
  return { start: start + 1, end: end + 1 };
}

/** Where an anchor points in a file's lines, or undefined when it is not there. */
export function locate(lines: string[], anchor: Anchor): Span | undefined {
  if (anchor.symbol !== undefined) {
    // A name with a dot is first looked for whole (a heading "Step 3.5"),
    // then as `Outer.inner`: the inner symbol within the outer one's block.
    if (anchor.symbol.includes('.')) {
      const whole = definitionLine(lines, anchor.symbol, 0, lines.length);
      if (whole >= 0) return blockFrom(lines, whole);
    }
    let span: Span = { start: 1, end: lines.length };
    for (const part of anchor.symbol.split('.')) {
      const at = definitionLine(lines, part, span.start - 1, span.end);
      if (at < 0) return undefined;
      span = blockFrom(lines, at);
    }
    return span;
  }
  if (anchor.marker !== undefined) {
    const marker = anchor.marker;
    const at = lines.findIndex((line) => line.includes(marker));
    if (at < 0) return undefined;
    let end = at;
    while (
      end + 1 < lines.length &&
      (lines[end + 1] ?? '').trim() !== '' &&
      end - at < MARKER_LINES
    ) {
      end += 1;
    }
    return { start: at + 1, end: end + 1 };
  }
  return { start: 1, end: Math.min(lines.length, MOST_LINES) };
}

/**
 * Reads the code an anchor points at, live from the working tree. When the
 * anchor is no longer found there and it records the build's commit, the
 * code is read at that commit and marked `built`.
 */
export async function resolveAnchor(course: Course, anchor: Anchor): Promise<ResolvedAnchor> {
  const repo = repoOf(course, anchor);
  const repoDir = insideRepo(course.root, repo.path);
  const file = insideRepo(repoDir, anchor.path);
  const cut = (lines: string[], span: Span, source: 'live' | 'built', commit?: string) => {
    const end = Math.min(span.end, span.start + MOST_LINES - 1);
    const resolved: ResolvedAnchor = {
      repo,
      path: anchor.path,
      lines: lines.slice(span.start - 1, end),
      start: span.start,
      truncated: end < span.end,
      source,
    };
    if (commit !== undefined) resolved.commit = commit;
    return resolved;
  };

  let live: string | undefined;
  try {
    live = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (live !== undefined) {
    const lines = live.replace(/\r\n/g, '\n').split('\n');
    const span = locate(lines, anchor);
    if (span !== undefined) return cut(lines, span, 'live', await headCommit(repoDir));
  }
  const sha = anchor.sha ?? repo.sha;
  if (sha !== undefined) {
    const built = await fileAt(repoDir, sha, anchor.path);
    if (built !== undefined) {
      const lines = built.replace(/\r\n/g, '\n').split('\n');
      const span = locate(lines, anchor);
      if (span !== undefined) return cut(lines, span, 'built', sha.slice(0, 7));
    }
  }
  const what = anchor.symbol ?? anchor.marker ?? anchor.path;
  throw new AnchorProblem(
    live === undefined
      ? `${repo.name}/${anchor.path} is no longer there.`
      : `${what} is no longer found in ${repo.name}/${anchor.path}.`,
  );
}
