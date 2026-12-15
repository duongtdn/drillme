import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGENTS } from '../src/agents.js';
import { loadCourse } from '../src/course/load.js';
import { type Served, serve } from '../src/server/app.js';
import { firstPrompt, readingSummary } from '../src/server/ask.js';
import type { CourseView, LessonView, ProgressView } from '../src/shared/types.js';
import { sampleProject } from './helpers.js';

describe('serve', () => {
  let served: Served;
  let token: string;
  const get = (path: string, withToken = true) =>
    fetch(new URL(path, served.url), { headers: withToken ? { 'cockpit-token': token } : {} });

  beforeAll(async () => {
    const web = mkdtempSync(join(tmpdir(), 'drillme-web-'));
    mkdirSync(join(web, 'assets'));
    writeFileSync(join(web, 'index.html'), '<!doctype html><title>page</title>');
    writeFileSync(join(web, 'assets', 'a.js'), 'export {};');
    served = await serve({
      root: sampleProject(),
      port: 0,
      agent: AGENTS[0] as (typeof AGENTS)[number],
      webDir: web,
      stateDirectory: mkdtempSync(join(tmpdir(), 'drillme-state-')),
    });
    token = new URL(served.link).hash.replace('#cockpit=', '');
  });

  afterAll(() => served?.close());

  it('refuses the API without the link’s token', async () => {
    expect((await get('/api/course', false)).status).toBe(401);
  });

  it('serves the course, a lesson and the learner’s progress', async () => {
    const course = (await (await get('/api/course')).json()) as CourseView;
    expect(course.title).toBe('Learn to work in tally');
    const lesson = (await (await get('/api/lessons/lesson.where-events-go')).json()) as LessonView;
    expect(lesson.blocks.length).toBeGreaterThan(3);
    expect((await get('/api/lessons/lesson.nope')).status).toBe(404);
    expect(await (await get('/api/progress')).json()).toEqual({ lessons: {} });
  });

  it('records a lesson read, with its version', async () => {
    const response = await fetch(new URL('/api/progress/lesson', served.url), {
      method: 'POST',
      headers: { 'cockpit-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ lesson: 'lesson.where-events-go', what: 'read', version: 'v1' }),
    });
    const progress = (await response.json()) as ProgressView;
    expect(progress.current).toBe('lesson.where-events-go');
    expect(progress.lessons['lesson.where-events-go']).toMatchObject({ version: 'v1' });
  });

  it('refuses a change from another site’s page', async () => {
    const response = await fetch(new URL('/api/progress/track', served.url), {
      method: 'POST',
      headers: {
        'cockpit-token': token,
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:9999',
      },
      body: JSON.stringify({ track: 'track.contributor' }),
    });
    expect(response.status).toBe(403);
  });

  it('serves the page for any path, and its files', async () => {
    expect(await (await get('/lesson/x', false)).text()).toContain('<title>page</title>');
    expect((await get('/assets/a.js', false)).headers.get('content-type')).toContain('javascript');
    expect((await get('/assets/missing.js', false)).status).toBe(404);
    expect((await get('/../package.json', false)).status).not.toBe(500);
  });
});

describe('firstPrompt', () => {
  it('names the skill, the thread, the paragraph and the question, quoted', async () => {
    const course = await loadCourse(sampleProject());
    const prompt = firstPrompt(
      course,
      {
        thread: 'abc123abc123',
        lesson: 'lesson.where-events-go',
        block: 'b1',
        question: 'Why """ here?',
      },
      'A request reaches the server.',
      ['unit.server'],
    );
    expect(prompt).toContain('Use the skill `ask` of the plugin drillme-runtime');
    expect(prompt).toContain('Thread: abc123abc123');
    expect(prompt).toContain('- tally: .');
    expect(prompt).toContain('"""\nA request reaches the server.\n"""');
    expect(prompt).toContain('Map entities it names: unit.server, flow.record-event, unit.store');
    expect(prompt).toContain('Why " " " here?');
  });
});

describe('readingSummary', () => {
  it('shows paths from the project, and skips steps that say nothing', () => {
    expect(readingSummary('/p/tally/src/store.ts', '/p/tally')).toBe('src/store.ts');
    expect(readingSummary('Read source and map files', '/p/tally')).toBe(
      'Read source and map files',
    );
    expect(readingSummary('drillme-runtime:ask', '/p/tally')).toBeUndefined();
    expect(readingSummary('  ', '/p/tally')).toBeUndefined();
  });
});
