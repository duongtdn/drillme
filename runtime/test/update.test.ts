import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCourse } from '../src/authoring/check.js';
import { courseCommand } from '../src/authoring/cli.js';
import { courseDrift } from '../src/course/drift.js';
import { renderLesson } from '../src/course/lesson.js';
import { loadCourse } from '../src/course/load.js';
import { headOf, sampleProject } from './helpers.js';

const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
    cwd: dir,
    stdio: 'pipe',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' },
  });

/** The sample course, built from its first commit; then the store's code moves and a file is added. */
function movedProject(): string {
  const dir = sampleProject();
  const state = JSON.parse(readFileSync(join(dir, 'drillme/state.json'), 'utf8'));
  state.repos[0].sha = headOf(dir);
  writeFileSync(join(dir, 'drillme/state.json'), JSON.stringify(state));
  git(dir, 'commit', '-qam', 'record the build');
  const store = join(dir, 'src/store.ts');
  writeFileSync(store, `${readFileSync(store, 'utf8')}\n// Events are now saved, too.\n`);
  mkdirSync(join(dir, 'src/persist'), { recursive: true });
  writeFileSync(join(dir, 'src/persist/file.ts'), 'export const file = "events.jsonl";\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'persist events');
  return dir;
}

describe('drift: what the code moved since the build', () => {
  it('follows the anchors to entities, lessons, QnA and outcomes, and finds new files', async () => {
    const course = await loadCourse(movedProject());
    const drift = await courseDrift(course);
    expect(drift.repos).toMatchObject([
      { name: 'tally', commits: 2, added: ['src/persist/file.ts'], deleted: [] },
    ]);
    expect(drift.entities).toEqual([
      { id: 'unit.store', paths: ['tally/src/store.ts'], broken: [] },
    ]);
    expect(drift.lessons).toEqual([
      {
        id: 'lesson.where-events-go',
        file: 'lessons/where-events-go.md',
        entities: ['unit.store'],
      },
    ]);
    expect(drift.qna).toEqual([{ id: 'qna.why-in-memory', entities: ['unit.store'] }]);
    expect(drift.outcomes).toEqual(['outcome.trace-event']);
    expect(drift.unmapped).toEqual(['tally/src/persist/file.ts']);
  });

  it('tells the check, and nothing once the update is recorded', async () => {
    const dir = movedProject();
    const findings = await checkCourse(await loadCourse(dir));
    expect(findings).toContainEqual(
      expect.objectContaining({
        where: 'lessons/where-events-go.md',
        message: expect.stringContaining('run /drillme:update'),
      }),
    );
    expect(await courseCommand(['updated', '--dir', dir])).toBe(0);
    const after = await loadCourse(dir);
    expect(after.state.updatedAt).toBe(new Date().toISOString().slice(0, 10));
    expect((await courseDrift(after)).entities).toEqual([]);
  });

  it('reads what changed for a learner, newest first', async () => {
    const dir = sampleProject();
    const file = join(dir, 'drillme/lessons/where-events-go.md');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'id: lesson.where-events-go\n',
        'id: lesson.where-events-go\nchanges:\n  - { at: 2026-12-01, what: "Older." }\n  - { at: "2026-12-20", what: "Events are now saved to a file." }\n',
      ),
    );
    const course = await loadCourse(dir);
    const lesson = course.lessons.get('lesson.where-events-go');
    if (lesson === undefined) throw new Error('no lesson');
    expect((await renderLesson(course, lesson)).meta.changes).toEqual([
      { at: '2026-12-20', what: 'Events are now saved to a file.' },
      { at: '2026-12-01', what: 'Older.' },
    ]);
  });
});
