import { access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { courseDrift } from '../course/drift.js';
import { splitFrontmatter, str, strList } from '../course/frontmatter.js';
import { loadCourse } from '../course/load.js';
import { checkCourse, type Finding } from './check.js';
import { dropOutcome } from './drop.js';
import { ignorePrivate } from './ignore.js';
import { sizeProject } from './size.js';
import {
  approve,
  type Change,
  compareParts,
  layerParts,
  type RawState,
  readRawState,
  refreshCommits,
  STAGE_STATES,
  STAGES,
  type StageName,
  type StageState,
  stagesOf,
  startState,
  statePath,
  writeRawState,
} from './state.js';

export const COURSE_HELP = `drillme course — the steps that make a course, for the authoring commands

Usage:
  drillme course start --mode team|solo   Write drillme/state.json: the mode, the
                                          repositories and their commits, every stage pending.
  drillme course status [--json]          Where each stage stands; approved layers edited since.
  drillme course stage <stage> <state> [--by <who>] [--outcome <id>]
                                          Set a stage (map, outcomes, evidence, activities,
                                          build) to pending, drafting, review or approved.
                                          Approving records the layer's hash; --outcome
                                          approves one outcome's lessons in the build.
  drillme course building <lesson>|none   The lesson being written now; the page says so.
  drillme course size [--json]            The project's size, and the survey split into units.
  drillme course check [--json]           What is wrong: problems, anchors, lessons.
  drillme course changes [--json]         What the code's moves since the build touch: entities,
                                          broken anchors, lessons, QnA, outcomes, files no entity
                                          anchors; and the learners' notes in drillme/inbox/.
  drillme course updated                  Record the repositories' commits now, and today as the
                                          course's update: the end of an update.
  drillme course drop <outcome> [--dry-run]
                                          Drop an outcome: its file, each lesson no other outcome
                                          holds, its place in tracks, other outcomes and shared
                                          lessons, its build approval. --dry-run says what would go.
  drillme course ignore                   Make git ignore drillme/.learner/ and drillme/.work/
                                          (.gitignore in team mode, .git/info/exclude in solo).

  --dir   The folder that holds drillme/ (default: the current folder).
`;

/** The learners' notes waiting in `drillme/inbox/`. */
export async function inboxNotes(
  folder: string,
): Promise<{ file: string; kind: string; refs: string[]; title: string }[]> {
  const { readdir, readFile } = await import('node:fs/promises');
  let files: string[] = [];
  try {
    files = (await readdir(join(folder, 'inbox'))).filter((f) => f.endsWith('.md')).sort();
  } catch {
    return [];
  }
  const notes = [];
  for (const file of files) {
    const { data, body } = splitFrontmatter(await readFile(join(folder, 'inbox', file), 'utf8'));
    const title = /^#\s+(.+)$/m.exec(body)?.[1] ?? file;
    notes.push({
      file: `drillme/inbox/${file}`,
      kind: str(data.kind) ?? 'note',
      refs: strList(data.refs),
      title,
    });
  }
  return notes;
}

interface Options {
  dir?: string;
  mode?: string;
  by?: string;
  outcome?: string;
  json?: boolean;
  'dry-run'?: boolean;
}

const out = (line = '') => console.log(line);

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

function describeChanges(changes: Change[]): string {
  return changes.map((change) => `${change.part} (${change.change})`).join(', ');
}

async function status(root: string, json: boolean): Promise<number> {
  const state = await readRawState(root);
  const stages = stagesOf(state);
  const report: Record<string, unknown> = {
    mode: state.mode,
    repos: state.repos,
    building: state.building ?? null,
    stages: {},
  };
  const lines: string[] = [];
  let next: string | undefined;
  for (const name of STAGES) {
    const stage = stages[name];
    const entry: Record<string, unknown> = { state: stage.state };
    let line = `${name.padEnd(11)} ${stage.state}`;
    if (stage.approved !== undefined) {
      const changes = compareParts(stage.approved.files, await layerParts(root, name));
      entry.approved = { at: stage.approved.at, by: stage.approved.by };
      entry.changed = changes;
      line += ` by ${stage.approved.by}, ${stage.approved.at.slice(0, 10)}`;
      if (changes.length > 0 && name !== 'build') {
        line += `\n            edited since: ${describeChanges(changes)}`;
      }
    }
    if (name === 'build' && stage.outcomes !== undefined) {
      const outcomes: Record<string, unknown> = {};
      for (const [id, approval] of Object.entries(stage.outcomes)) {
        const changes = compareParts(approval.files, await layerParts(root, 'build', id));
        outcomes[id] = { at: approval.at, by: approval.by, changed: changes };
        line += `\n            ${id} approved by ${approval.by}${changes.length > 0 ? `; edited since: ${describeChanges(changes)}` : ''}`;
      }
      entry.outcomes = outcomes;
    }
    if (next === undefined && stage.state !== 'approved') next = name;
    (report.stages as Record<string, unknown>)[name] = entry;
    lines.push(line);
  }
  report.next = next ?? null;

  try {
    const course = await loadCourse(root);
    const listed = [...course.outcomes.values()].flatMap((outcome) => outcome.lessons);
    const missing = listed.filter((id) => !course.lessons.has(id));
    report.lessons = { listed: listed.length, written: listed.length - missing.length, missing };
    lines.push('', `Lessons: ${listed.length - missing.length} of ${listed.length} written.`);
  } catch {
    // A course too broken to read: `drillme course check` says why.
  }
  if (json) {
    out(JSON.stringify(report, null, 2));
    return 0;
  }
  out(`Mode: ${String(state.mode)}`);
  for (const line of lines) out(line);
  out(next === undefined ? '\nEvery stage is approved.' : `\nNext: ${next}.`);
  if (typeof state.building === 'string') out(`Writing now: ${state.building}.`);
  return 0;
}

async function setStage(root: string, args: string[], options: Options): Promise<number> {
  const [name, value] = args as [string | undefined, string | undefined];
  if (!STAGES.includes(name as StageName) || !STAGE_STATES.includes(value as StageState)) {
    console.error(`Usage: drillme course stage <${STAGES.join('|')}> <${STAGE_STATES.join('|')}>`);
    return 2;
  }
  const stageName = name as StageName;
  const stageState = value as StageState;
  const state: RawState = await readRawState(root);
  const stages = stagesOf(state);
  const stage = stages[stageName];
  const by = options.by ?? (state.mode === 'solo' ? 'learner' : 'maintainer');
  if (options.outcome !== undefined) {
    if (stageName !== 'build' || stageState !== 'approved') {
      console.error('--outcome goes with `stage build approved` only.');
      return 2;
    }
    const approval = await approve(root, 'build', by, options.outcome);
    if (Object.keys(approval.files).length === 0) {
      console.error(`${options.outcome} has no lesson written yet.`);
      return 1;
    }
    stage.outcomes = { ...stage.outcomes, [options.outcome]: approval };
    if (stage.state === 'pending') stage.state = 'drafting';
    out(
      `${options.outcome}: its lessons are approved (${Object.keys(approval.files).join(', ')}).`,
    );
  } else {
    stage.state = stageState;
    if (stageState === 'approved') {
      stage.approved = await approve(root, stageName, by);
      if (stageName === 'map') await refreshCommits(root, state);
      out(`${stageName}: approved by ${by} (${Object.keys(stage.approved.files).length} parts).`);
    } else {
      delete stage.approved;
      out(`${stageName}: ${stageState}.`);
    }
  }
  state.stages = stages;
  state.updatedAt = new Date().toISOString().slice(0, 10);
  await writeRawState(root, state);
  return 0;
}

function printFindings(findings: Finding[]): void {
  const order = { error: 0, warning: 1, note: 2 } as const;
  const sorted = [...findings].sort((a, b) => order[a.level] - order[b.level]);
  for (const finding of sorted) {
    const mark = finding.level === 'error' ? '✗' : finding.level === 'warning' ? '!' : '·';
    out(`${mark} ${finding.where}: ${finding.message}`);
  }
  const errors = findings.filter((finding) => finding.level === 'error').length;
  const warnings = findings.filter((finding) => finding.level === 'warning').length;
  out(
    errors + warnings === 0 ? '✓ No problem found.' : `\n${errors} errors, ${warnings} warnings.`,
  );
}

export async function courseCommand(argv: string[]): Promise<number> {
  let parsed: { values: Options; positionals: string[] };
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        dir: { type: 'string' },
        mode: { type: 'string' },
        by: { type: 'string' },
        outcome: { type: 'string' },
        json: { type: 'boolean' },
        'dry-run': { type: 'boolean' },
      },
    }) as { values: Options; positionals: string[] };
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${COURSE_HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  const root = resolve(values.dir ?? '.');
  const hasState = await exists(statePath(root));
  const needsState = [
    'status',
    'stage',
    'building',
    'check',
    'ignore',
    'changes',
    'updated',
    'drop',
  ];
  if (command !== undefined && needsState.includes(command) && !hasState) {
    console.error(
      'No course here: there is no drillme/state.json. Run `drillme course start` first.',
    );
    return 1;
  }

  switch (command) {
    case 'start': {
      if (values.mode !== 'team' && values.mode !== 'solo') {
        console.error('Usage: drillme course start --mode team|solo');
        return 2;
      }
      if (hasState) {
        console.error('drillme/state.json is already there: run `drillme course status`.');
        return 1;
      }
      const state = await startState(root, values.mode);
      const { mkdir } = await import('node:fs/promises');
      await mkdir(resolve(root, 'drillme'), { recursive: true });
      await writeRawState(root, state);
      const repos = (state.repos as { name: string; path: string; sha?: string }[])
        .map((repo) => `${repo.name} (${repo.path}${repo.sha ? ` @ ${repo.sha}` : ''})`)
        .join(', ');
      out(`Wrote drillme/state.json: ${values.mode} mode; repositories: ${repos || 'none found'}.`);
      return 0;
    }
    case 'status':
      return status(root, values.json === true);
    case 'stage':
      return setStage(root, rest, values);
    case 'building': {
      const [lesson] = rest;
      if (lesson === undefined) {
        console.error('Usage: drillme course building <lesson>|none');
        return 2;
      }
      const state = await readRawState(root);
      if (lesson === 'none') delete state.building;
      else state.building = lesson;
      await writeRawState(root, state);
      out(lesson === 'none' ? 'No lesson is being written.' : `Writing ${lesson}.`);
      return 0;
    }
    case 'size': {
      const size = await sizeProject(root);
      if (values.json) {
        out(JSON.stringify(size, null, 2));
        return 0;
      }
      out(`${size.lines} lines of code in ${size.repos.length} repositories.\n`);
      for (const repo of size.repos) {
        const languages = Object.entries(repo.languages)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 4)
          .map(([language, lines]) => `${language} ${lines}`)
          .join(', ');
        out(
          `${repo.name} (${repo.path}): ${repo.lines} lines of code (${repo.testLines} of tests), ${repo.docLines} of Markdown, ${repo.files} files; ${languages || 'no code'}`,
        );
        out(
          `  ${repo.commits90} commits in 90 days${repo.lastCommit ? `, last ${repo.lastCommit}` : ''}`,
        );
        out(`  manifests: ${repo.manifests.join(', ') || 'none'}`);
        out(`  docs: ${repo.docs.join(', ') || 'none'}`);
        for (const module of repo.modules.slice(0, 15)) {
          out(
            `  ${module.path.padEnd(32)} ${String(module.lines).padStart(7)} lines ${String(module.files).padStart(5)} files ${String(module.commits).padStart(4)} commits`,
          );
        }
        if (repo.modules.length > 15) out(`  … and ${repo.modules.length - 15} more`);
      }
      out('\nSurvey units:');
      for (const unit of size.units) out(`  ${unit.name} (weight ${unit.weight})`);
      return 0;
    }
    case 'check': {
      const course = await loadCourse(root);
      const findings = await checkCourse(course);
      if (values.json) out(JSON.stringify(findings, null, 2));
      else printFindings(findings);
      return findings.some((finding) => finding.level === 'error') ? 1 : 0;
    }
    case 'changes': {
      const course = await loadCourse(root);
      const drift = await courseDrift(course);
      const inbox = await inboxNotes(course.folder);
      if (values.json) {
        out(JSON.stringify({ ...drift, inbox }, null, 2));
        return 0;
      }
      for (const repo of drift.repos) {
        out(
          `${repo.name}: ${repo.commits} commit(s) since ${repo.from.slice(0, 7)}; ${repo.changed.length} file(s) changed, ${repo.added.length} added, ${repo.deleted.length} deleted.`,
        );
      }
      const list = (title: string, items: string[]) => {
        if (items.length > 0) out(`\n${title}:\n${items.map((i) => `  ${i}`).join('\n')}`);
      };
      list(
        'Entities whose anchored files changed',
        drift.entities.map(
          (e) =>
            `${e.id}: ${e.paths.join(', ')}${e.broken.length > 0 ? ` — broken: ${e.broken.join(', ')}` : ''}`,
        ),
      );
      list(
        'Lessons that name them',
        drift.lessons.map((l) => `${l.id} (${l.file}): ${l.entities.join(', ')}`),
      );
      list(
        'QnA that rest on them',
        drift.qna.map((q) => `${q.id}: ${q.entities.join(', ')}`),
      );
      list('Outcomes of those lessons', drift.outcomes);
      list('Files added that no entity anchors', drift.unmapped);
      list(
        'Learners’ notes in drillme/inbox/',
        inbox.map((n) => `${n.file} — ${n.kind}: ${n.title} (${n.refs.join(', ')})`),
      );
      if (drift.entities.length === 0 && drift.unmapped.length === 0 && inbox.length === 0) {
        out('\nNothing to update: no anchored code moved, no new files, no notes.');
      }
      return 0;
    }
    case 'drop': {
      const [outcome] = rest;
      if (outcome === undefined) {
        console.error('Usage: drillme course drop <outcome> [--dry-run]');
        return 2;
      }
      let result: Awaited<ReturnType<typeof dropOutcome>>;
      try {
        result = await dropOutcome(root, outcome, values['dry-run'] !== true);
      } catch (error) {
        console.error((error as Error).message);
        return 1;
      }
      if (values.json) {
        out(JSON.stringify(result, null, 2));
        return 0;
      }
      const verb = values['dry-run'] === true ? 'Would' : 'Did';
      out(`${verb} remove: ${result.removed.join(', ')}`);
      if (result.edited.length > 0) out(`${verb} edit: ${result.edited.join(', ')}`);
      if (result.shared.length > 0) {
        out(
          `Kept, another outcome holds them: ${result.shared.join(', ')}: read them again for what only served ${outcome}.`,
        );
      }
      return 0;
    }
    case 'updated': {
      const state = await readRawState(root);
      await refreshCommits(root, state);
      state.updatedAt = new Date().toISOString().slice(0, 10);
      delete state.building;
      await writeRawState(root, state);
      out(`Recorded the commits of today's code, and ${state.updatedAt} as the course's update.`);
      return 0;
    }
    case 'ignore': {
      const state = await readRawState(root);
      const mode = state.mode === 'solo' ? 'solo' : 'team';
      const result = await ignorePrivate(root, mode);
      if (result.noGit) {
        out('The project is not in a git repository: nothing to ignore.');
        return 0;
      }
      if (result.courseIgnored !== undefined) {
        out(
          `The course itself is ignored by git (${result.courseIgnored}): let drillme/ in, but not drillme/.learner/ or drillme/.work/.`,
        );
      }
      if (result.wrote !== undefined)
        out(`Added to ${result.wrote.file}: ${result.wrote.lines.join(' ')}`);
      if (result.already.length > 0) out(`Already ignored: ${result.already.join(' ')}`);
      return result.courseIgnored === undefined ? 0 : 1;
    }
    default:
      (command === undefined ? console.log : console.error)(COURSE_HELP);
      return command === undefined ? 0 : 2;
  }
}
