import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CourseFormatTooNew, loadCourse, NoCourse } from '../src/course/load.js';
import { courseView, searchIndex } from '../src/course/view.js';
import { sampleProject } from './helpers.js';

describe('loadCourse', () => {
  it('reads the map, the plan, the lessons and the QnA', async () => {
    const course = await loadCourse(sampleProject());
    expect(course.problems).toEqual([]);
    expect(course.title).toBe('Learn to work in tally');
    expect([...course.entities.keys()].sort()).toEqual([
      'flow.record-event',
      'unit.report',
      'unit.server',
      'unit.store',
    ]);
    expect(course.entities.get('unit.store')?.anchors.add).toEqual({
      path: 'src/store.ts',
      symbol: 'Store.add',
    });
    expect(course.entities.get('unit.report')?.provenance).toBe('asserted');
    expect(course.tracks.map((t) => t.id)).toEqual(['track.contributor']);
    expect(course.lessons.get('lesson.where-events-go')?.version).toMatch(/^[0-9a-f]{16}$/);
    expect(course.qna.map((q) => q.id)).toEqual(['qna.why-in-memory']);
  });

  it('lists what is wrong in the folder, and goes on reading', async () => {
    const dir = sampleProject();
    writeFileSync(join(dir, 'drillme/lessons/broken.md'), '---\ntitle: no id\n---\nText.\n');
    writeFileSync(
      join(dir, 'drillme/lessons/stray.md'),
      '---\nid: lesson.stray\noutcomes: [outcome.nope]\nrefs: [unit.nope]\n---\nText.\n',
    );
    const course = await loadCourse(dir);
    expect(course.lessons.has('lesson.where-events-go')).toBe(true);
    expect(course.problems).toEqual([
      'lessons/broken.md: no `id` in its frontmatter; skipped.',
      'Lesson lesson.stray: the reference unit.nope does not exist.',
      'Lesson lesson.stray: the outcome outcome.nope does not exist.',
    ]);
  });

  it('refuses a course newer than the runtime, and a folder with none', async () => {
    const dir = sampleProject();
    writeFileSync(join(dir, 'drillme/state.json'), '{"format": 99, "mode": "team"}');
    await expect(loadCourse(dir)).rejects.toBeInstanceOf(CourseFormatTooNew);
    await expect(loadCourse(join(dir, 'src'))).rejects.toBeInstanceOf(NoCourse);
  });
});

describe('courseView', () => {
  it('orders lessons by the track’s groups and marks planned ones in preparation', async () => {
    const view = courseView(await loadCourse(sampleProject()));
    expect(view.tracks[0]?.groups).toEqual([
      { title: 'How an event moves', lessons: ['lesson.where-events-go'] },
      { title: 'Reporting', lessons: ['lesson.reports'] },
    ]);
    expect(view.lessons['lesson.reports']).toMatchObject({ status: 'preparing', title: 'Reports' });
    expect(view.lessons['lesson.where-events-go']).toMatchObject({
      status: 'ready',
      repos: ['tally'],
    });
    expect(view.tracks[0]?.outcomes.map((o) => o.title)).toEqual([
      'Trace an event from the request to the count',
      'Add a new report to the script',
    ]);
  });

  it('indexes lessons and QnA as plain text', async () => {
    const index = searchIndex(await loadCourse(sampleProject()));
    const lesson = index.find((entry) => entry.id === 'lesson.where-events-go');
    expect(lesson?.text).toContain('A request reaches the server, which hands it to the store');
    expect(index.some((entry) => entry.kind === 'qna')).toBe(true);
  });
});

describe('loadCourse, with a broken file', () => {
  it('lists frontmatter that is not YAML, and reads the rest', async () => {
    const dir = sampleProject();
    writeFileSync(
      join(dir, 'drillme/map/flows/record-event.md'),
      '---\nid: flow.record-event\nrelates:\n\n- { to: unit.server }\n  provenance: derived\n---\n',
    );
    const course = await loadCourse(dir);
    expect(course.problems[0]).toBe(
      'map/flows/record-event.md: its frontmatter is not valid YAML (line 6); skipped.',
    );
    expect(course.lessons.has('lesson.where-events-go')).toBe(true);
  });
});
