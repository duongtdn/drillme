import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGENTS } from '../src/agents.js';
import { checkCourse } from '../src/authoring/check.js';
import { renderLesson } from '../src/course/lesson.js';
import { loadCourse } from '../src/course/load.js';
import { type Served, serve } from '../src/server/app.js';
import type { DiagramBlock } from '../src/shared/types.js';
import { sampleProject } from './helpers.js';

describe('the whole first', () => {
  it('notes a track that does not open with an orientation outcome, until it does', async () => {
    const dir = sampleProject();
    const note = (findings: Awaited<ReturnType<typeof checkCourse>>) =>
      findings.find((f) => f.where === 'track.contributor' && f.message.includes('orientation'));
    expect(note(await checkCourse(await loadCourse(dir)))).toBeDefined();

    const file = join(dir, 'drillme/plan/outcomes/trace-event.md');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'id: outcome.trace-event\n',
        'id: outcome.trace-event\nkind: orientation\n',
      ),
    );
    const course = await loadCourse(dir);
    expect(course.outcomes.get('outcome.trace-event')?.orientation).toBe(true);
    expect(note(await checkCourse(course))).toBeUndefined();
  });

  it('marks where a lesson sits on the picture', async () => {
    const dir = sampleProject();
    const file = join(dir, 'drillme/lessons/where-events-go.md');
    writeFileSync(
      file,
      `${readFileSync(file, 'utf8')}
:::diagram[Where this sits]{ids="unit.server unit.store unit.report" highlight="unit.store"}
:::

:::diagram[Wrong]{ids="unit.server" highlight="unit.store"}
:::
`,
    );
    const course = await loadCourse(dir);
    const lesson = course.lessons.get('lesson.where-events-go');
    if (lesson === undefined) throw new Error('no lesson');
    const diagrams = (await renderLesson(course, lesson)).blocks.filter(
      (b): b is DiagramBlock => b.kind === 'diagram',
    );
    const [here, wrong] = diagrams.slice(-2);
    expect(here).toMatchObject({ title: 'Where this sits', highlight: ['unit.store'] });
    expect(here?.problem).toBeUndefined();
    expect(wrong?.problem).toBe('To mark, but not drawn: unit.store.');
  });
});

describe('feedback', () => {
  let served: Served;
  let token: string;
  const root = sampleProject();
  const post = (body: unknown) =>
    fetch(new URL('/api/feedback', served.url), {
      method: 'POST',
      headers: { 'cockpit-token': token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    served = await serve({
      root,
      port: 0,
      agent: AGENTS[0] as (typeof AGENTS)[number],
      webDir: mkdtempSync(join(tmpdir(), 'drillme-web-')),
      stateDirectory: mkdtempSync(join(tmpdir(), 'drillme-state-')),
    });
    token = new URL(served.link).hash.replace('#cockpit=', '');
  });
  afterAll(() => served?.close());

  it('writes a reader’s feedback on a lesson or a track to the inbox', async () => {
    const first = await post({
      target: 'lesson.where-events-go',
      text: 'It jumps into the code. Start from the picture.',
    });
    expect(await first.json()).toEqual({ written: 'drillme/inbox/feedback-where-events-go.md' });
    const again = await post({ target: 'lesson.where-events-go', text: 'Still too fast.' });
    expect(await again.json()).toEqual({ written: 'drillme/inbox/feedback-where-events-go-2.md' });
    const track = await post({ target: 'track.contributor', text: 'No big picture.' });
    expect(await track.json()).toEqual({ written: 'drillme/inbox/feedback-contributor.md' });

    const note = readFileSync(join(root, 'drillme/inbox/feedback-where-events-go.md'), 'utf8');
    expect(note).toContain('kind: "feedback"');
    expect(note).toContain('refs: ["lesson.where-events-go"]');
    expect(note).toContain('# Feedback on “Where does an event go?”');
    expect(note).toContain('Start from the picture.');
    const course = await loadCourse(root);
    expect(course.problems).toEqual([]);
  });

  it('refuses an unknown target, an empty text, and no token', async () => {
    expect((await post({ target: 'lesson.nope', text: 'x' })).status).toBe(404);
    expect((await post({ target: 'course', text: '  ' })).status).toBe(400);
    const anonymous = await fetch(new URL('/api/feedback', served.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ target: 'course', text: 'x' }),
    });
    expect(anonymous.status).toBe(401);
  });
});
