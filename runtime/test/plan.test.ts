import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { courseCommand } from '../src/authoring/cli.js';
import { dropOutcome } from '../src/authoring/drop.js';
import { loadCourse } from '../src/course/load.js';
import { sampleProject } from './helpers.js';

const read = (dir: string, file: string) => readFileSync(join(dir, 'drillme', file), 'utf8');

describe('dropping an outcome', () => {
  it('removes it, its own lessons, its place in tracks and in other outcomes', async () => {
    const dir = sampleProject();
    const preview = await dropOutcome(dir, 'outcome.trace-event', false);
    expect(preview).toEqual({
      outcome: 'outcome.trace-event',
      removed: ['drillme/plan/outcomes/trace-event.md', 'drillme/lessons/where-events-go.md'],
      edited: ['drillme/plan/outcomes/add-metric.md', 'drillme/plan/tracks/contributor.md'],
      shared: [],
    });
    expect(existsSync(join(dir, 'drillme/lessons/where-events-go.md'))).toBe(true);

    expect(await courseCommand(['drop', 'outcome.trace-event', '--dir', dir])).toBe(0);
    expect(existsSync(join(dir, 'drillme/lessons/where-events-go.md'))).toBe(false);
    expect(read(dir, 'plan/outcomes/add-metric.md')).toContain('depends: []');
    const track = read(dir, 'plan/tracks/contributor.md');
    expect(track).not.toContain('How an event moves');
    expect(track).toContain('outcomes: [outcome.add-metric]');
    const course = await loadCourse(dir);
    expect([...course.outcomes.keys()]).toEqual(['outcome.add-metric']);
    expect(course.tracks[0]?.groups).toEqual([
      { title: 'Reporting', outcomes: ['outcome.add-metric'] },
    ]);
  });

  it('keeps a lesson another outcome holds, and says to read it again', async () => {
    const dir = sampleProject();
    const file = join(dir, 'drillme/lessons/where-events-go.md');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'outcomes: [outcome.trace-event]',
        'outcomes: [outcome.trace-event, outcome.add-metric]',
      ),
    );
    const result = await dropOutcome(dir, 'outcome.add-metric', true);
    expect(result.removed).toEqual(['drillme/plan/outcomes/add-metric.md']);
    expect(result.shared).toEqual(['lesson.where-events-go']);
    expect(read(dir, 'lessons/where-events-go.md')).toMatch(
      /^---\nid: lesson.where-events-go\ntitle: Where does an event go\?\noutcomes: \[outcome.trace-event\]\n/,
    );
  });

  it('refuses an outcome the plan does not have', async () => {
    await expect(dropOutcome(sampleProject(), 'outcome.nope', false)).rejects.toThrow(
      'No outcome outcome.nope',
    );
  });
});
