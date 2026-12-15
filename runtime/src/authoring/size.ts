import { execFile } from 'node:child_process';
import { open, readdir } from 'node:fs/promises';
import { basename, extname, join, posix, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { findRepos } from './state.js';

const run = promisify(execFile);

/** Folders whose children are the modules: `packages/api` is a module, `packages` is not. */
const CONTAINERS = new Set([
  'packages',
  'apps',
  'libs',
  'services',
  'crates',
  'modules',
  'plugins',
  'cmd',
  'components',
  'projects',
]);
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  'target',
  'vendor',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
]);
/** The course folder at a repository's top: drillme's own files, not the project's. */
const COURSE = /^drillme\//;
const SKIP_FILES =
  /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|Cargo\.lock|poetry\.lock|go\.sum|composer\.lock|Gemfile\.lock)$|\.min\.(js|css)$|\.map$/;
const MANIFESTS = new Set([
  'package.json',
  'pnpm-workspace.yaml',
  'turbo.json',
  'nx.json',
  'Cargo.toml',
  'go.mod',
  'pyproject.toml',
  'setup.py',
  'requirements.txt',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'Gemfile',
  'composer.json',
  'mix.exs',
  'CMakeLists.txt',
  'Makefile',
  'Dockerfile',
  'docker-compose.yml',
  'compose.yaml',
]);
const DOCS = /^(readme|contributing|architecture|design|changelog|claude|agents)(\.[a-z]+)?$/i;
const LANGUAGES: Record<string, string> = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.py': 'Python',
  '.go': 'Go',
  '.rs': 'Rust',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.rb': 'Ruby',
  '.php': 'PHP',
  '.cs': 'C#',
  '.c': 'C',
  '.h': 'C',
  '.cc': 'C++',
  '.cpp': 'C++',
  '.hpp': 'C++',
  '.swift': 'Swift',
  '.ex': 'Elixir',
  '.exs': 'Elixir',
  '.scala': 'Scala',
  '.sh': 'Shell',
  '.sql': 'SQL',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.css': 'CSS',
  '.scss': 'CSS',
  '.html': 'HTML',
  '.md': 'Markdown',
  '.mdx': 'Markdown',
  '.yml': 'YAML',
  '.yaml': 'YAML',
  '.json': 'JSON',
  '.toml': 'TOML',
};
/** Kinds of file that count as code for sizing; docs and data are listed but weigh nothing. */
const NOT_CODE = new Set(['Markdown', 'YAML', 'JSON', 'TOML']);
const MOST_BYTES = 1_000_000;

export interface Module {
  /** From the project's root, with `/`. */
  path: string;
  files: number;
  /** Lines of code, tests included. */
  lines: number;
  /** Lines of tests. */
  testLines: number;
  /** Commits in the last 90 days that touched it. */
  commits: number;
}

export interface RepoSize {
  name: string;
  path: string;
  files: number;
  /** Lines of code, tests included: docs and data files are left out. */
  lines: number;
  testLines: number;
  /** Lines of Markdown. */
  docLines: number;
  languages: Record<string, number>;
  modules: Module[];
  manifests: string[];
  docs: string[];
  commits90: number;
  lastCommit?: string;
}

export interface Unit {
  name: string;
  /** Folders (or files) from the project's root. */
  paths: string[];
  /** What the unit weighs for an explorer: code, plus tests and docs at a quarter. */
  weight: number;
}

export interface ProjectSize {
  repos: RepoSize[];
  lines: number;
  units: Unit[];
}

/** A file as the split weighs it. */
interface Weighed {
  /** From the project's root. */
  path: string;
  weight: number;
}

const TEST = /(^|\/)(tests?|__tests__|spec|specs|e2e)\/|[._-](test|spec)\.[a-z]+$|_test\.go$/i;

const slash = (path: string) => path.split(sep).join('/');

async function listFiles(dir: string): Promise<string[]> {
  try {
    const { stdout } = await run(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      {
        cwd: dir,
        maxBuffer: 256 * 1024 * 1024,
      },
    );
    return stdout
      .split('\0')
      .filter(
        (file) =>
          file !== '' &&
          !SKIP_FILES.test(file) &&
          !file.split('/').some((part) => SKIP_DIRS.has(part)) &&
          !COURSE.test(file),
      );
  } catch {
    const files: string[] = [];
    const entries = await readdir(dir, { withFileTypes: true, recursive: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const path = slash(relative(dir, join(entry.parentPath, entry.name)));
      if (path.split('/').some((part) => SKIP_DIRS.has(part)) || SKIP_FILES.test(path)) continue;
      files.push(path);
    }
    return files;
  }
}

/** Lines of a text file; 0 for a binary or a very large one. */
async function countLines(file: string): Promise<number> {
  let handle: import('node:fs/promises').FileHandle | undefined;
  try {
    handle = await open(file, 'r');
    const { size } = await handle.stat();
    if (size > MOST_BYTES) return 0;
    const buffer = Buffer.alloc(size);
    await handle.read(buffer, 0, size, 0);
    if (buffer.includes(0)) return 0;
    let lines = 0;
    for (const byte of buffer) if (byte === 10) lines++;
    return size > 0 && buffer[size - 1] !== 10 ? lines + 1 : lines;
  } catch {
    return 0;
  } finally {
    await handle?.close();
  }
}

/** The module a file belongs to: its top folder, or the folder below a container. */
function moduleOf(file: string): string {
  const parts = file.split('/');
  if (parts.length === 1) return '.';
  const top = parts[0] ?? '.';
  if (CONTAINERS.has(top) && parts.length > 2) return `${top}/${parts[1]}`;
  return top;
}

async function activity(
  dir: string,
): Promise<{ commits: number; touched: Map<string, number>; last?: string }> {
  const touched = new Map<string, number>();
  try {
    const { stdout } = await run(
      'git',
      ['log', '--since=90.days', '--name-only', '--format=@@%cs'],
      {
        cwd: dir,
        maxBuffer: 256 * 1024 * 1024,
      },
    );
    let commits = 0;
    let seen = new Set<string>();
    for (const line of stdout.split('\n')) {
      if (line.startsWith('@@')) {
        commits++;
        seen = new Set();
      } else if (line !== '') {
        const module = moduleOf(line);
        if (!seen.has(module)) {
          seen.add(module);
          touched.set(module, (touched.get(module) ?? 0) + 1);
        }
      }
    }
    const { stdout: last } = await run('git', ['log', '-1', '--format=%cs'], { cwd: dir });
    return { commits, touched, last: last.trim() || undefined } as {
      commits: number;
      touched: Map<string, number>;
      last?: string;
    };
  } catch {
    return { commits: 0, touched };
  }
}

async function sizeRepo(
  root: string,
  name: string,
  path: string,
): Promise<{ size: RepoSize; weighed: Weighed[] }> {
  const dir = join(root, path);
  const prefix = path === '.' ? '' : `${slash(path)}/`;
  const modules = new Map<string, Module>();
  const languages: Record<string, number> = {};
  const manifests: string[] = [];
  const docs: string[] = [];
  const weighed: Weighed[] = [];
  let lines = 0;
  let testLines = 0;
  let docLines = 0;
  const files = await listFiles(dir);
  for (const file of files) {
    const base = basename(file);
    const depth = file.split('/').length;
    if (MANIFESTS.has(base) && depth <= 3) manifests.push(file);
    if ((DOCS.test(base) && depth <= 2) || /(^|\/)(docs?|adr|adrs|decisions)\//i.test(file)) {
      if (docs.length < 40) docs.push(file);
    }
    const language = LANGUAGES[extname(file).toLowerCase()];
    if (language === undefined) continue;
    const count = await countLines(join(dir, file));
    const key = moduleOf(file);
    const module = modules.get(key) ?? {
      path: posix.join(prefix, key),
      files: 0,
      lines: 0,
      testLines: 0,
      commits: 0,
    };
    module.files++;
    let weight = count / 4;
    if (language === 'Markdown') docLines += count;
    if (!NOT_CODE.has(language)) {
      languages[language] = (languages[language] ?? 0) + count;
      module.lines += count;
      lines += count;
      if (TEST.test(file)) {
        module.testLines += count;
        testLines += count;
      } else {
        weight = count;
      }
    }
    modules.set(key, module);
    weighed.push({ path: `${prefix}${file}`, weight });
  }
  const { commits, touched, last } = await activity(dir);
  for (const [key, count] of touched) {
    const module = modules.get(key);
    if (module !== undefined) module.commits = count;
  }
  const size: RepoSize = {
    name,
    path,
    files: files.length,
    lines,
    testLines,
    docLines,
    languages,
    modules: [...modules.values()].sort((a, b) => b.lines - a.lines),
    manifests: manifests.sort(),
    docs: docs.sort(),
    commits90: commits,
  };
  if (last !== undefined) size.lastCommit = last;
  return { size, weighed };
}

const total = (files: Weighed[]) => files.reduce((sum, file) => sum + file.weight, 0);

/** How deep below a repository's top the split goes: `src/server`, never further. */
const SPLIT_DEPTH = 2;

/**
 * Splits files under `prefix` by their next folder, splitting again any
 * part still too heavy, `depth` levels at most. A folder's own files are one
 * part, written `folder/*`.
 */
function splitFolder(prefix: string, files: Weighed[], target: number, depth: number): Unit[] {
  const groups = new Map<string, Weighed[]>();
  const loose: Weighed[] = [];
  for (const file of files) {
    const rest = file.path.slice(prefix.length).split('/');
    if (rest.length === 1) loose.push(file);
    else groups.set(rest[0] ?? '', [...(groups.get(rest[0] ?? '') ?? []), file]);
  }
  const units: Unit[] = [];
  for (const [folder, inside] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const path = `${prefix}${folder}`;
    const weight = total(inside);
    const deeper = inside.some((file) => file.path.slice(path.length + 1).includes('/'));
    if (weight > target * 1.5 && deeper && depth > 1) {
      units.push(...splitFolder(`${path}/`, inside, target, depth - 1));
    } else {
      units.push({ name: path, paths: [path], weight });
    }
  }
  if (loose.length > 0) {
    units.push({ name: `${prefix}*`, paths: [`${prefix}*`], weight: total(loose) });
  }
  return units;
}

function nameOf(paths: string[]): string {
  const shown = paths.slice(0, 3).join(', ');
  return paths.length > 3 ? `${shown} and ${paths.length - 3} more` : shown;
}

/**
 * Splits the project into units of comparable weight for the survey: a
 * repository whole when it is not heavy, a heavy one by folder (again
 * inside a folder still too heavy); light neighbours are grouped; `most`
 * units at most.
 */
export function splitUnits(repos: { path: string; weighed: Weighed[] }[], most = 8): Unit[] {
  const weightAll = repos.reduce((sum, repo) => sum + total(repo.weighed), 0);
  const target = Math.max(2000, Math.ceil(weightAll / most));
  let units: Unit[] = [];
  for (const repo of repos) {
    const weight = total(repo.weighed);
    const path = repo.path === '.' ? '.' : slash(repo.path);
    if (weight <= target * 1.5) units.push({ name: path, paths: [path], weight });
    else
      units.push(...splitFolder(path === '.' ? '' : `${path}/`, repo.weighed, target, SPLIT_DEPTH));
  }
  // Group the light ones, in order, so neighbours stay together.
  const grouped: Unit[] = [];
  for (const unit of units) {
    const previous = grouped.at(-1);
    if (
      previous !== undefined &&
      (previous.weight < target / 2 || unit.weight < target / 4) &&
      previous.weight + unit.weight <= target * 1.5
    ) {
      previous.paths.push(...unit.paths);
      previous.weight += unit.weight;
    } else {
      grouped.push({ ...unit, paths: [...unit.paths] });
    }
  }
  units = grouped;
  while (units.length > most) {
    let best = 0;
    for (let i = 1; i < units.length - 1; i++) {
      const pair = (units[i]?.weight ?? 0) + (units[i + 1]?.weight ?? 0);
      if (pair < (units[best]?.weight ?? 0) + (units[best + 1]?.weight ?? 0)) best = i;
    }
    const [a, b] = [units[best], units[best + 1]];
    if (a === undefined || b === undefined) break;
    units.splice(best, 2, {
      name: '',
      paths: [...a.paths, ...b.paths],
      weight: a.weight + b.weight,
    });
  }
  return units.map((unit) => ({
    ...unit,
    name: nameOf(unit.paths),
    weight: Math.round(unit.weight),
  }));
}

export async function sizeProject(root: string): Promise<ProjectSize> {
  const found = await findRepos(root);
  const sized: { size: RepoSize; weighed: Weighed[] }[] = [];
  for (const repo of found.length > 0 ? found : [{ name: basename(root), path: '.' }]) {
    sized.push(await sizeRepo(root, repo.name, repo.path));
  }
  return {
    repos: sized.map((repo) => repo.size),
    lines: sized.reduce((sum, repo) => sum + repo.size.lines, 0),
    units: splitUnits(sized.map((repo) => ({ path: repo.size.path, weighed: repo.weighed }))),
  };
}
