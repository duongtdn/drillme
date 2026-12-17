import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGENTS, modelsOf } from '../src/agents.js';
import { checkCourse } from '../src/authoring/check.js';
import { findPart, renderLesson } from '../src/course/lesson.js';
import { loadCourse } from '../src/course/load.js';
import { type Served, serve } from '../src/server/app.js';
import { linesAsked } from '../src/server/ask.js';
import { jobId, offered } from '../src/server/models.js';
import type { CodeTourBlock, StatusView } from '../src/shared/types.js';
import { sampleProject } from './helpers.js';

const claude = AGENTS[0] as (typeof AGENTS)[number];

describe('the model', () => {
  it("is the agent's list, which the config may replace", () => {
    expect(modelsOf(claude, {}).map((m) => m.id)).toEqual(['opus', 'sonnet', 'haiku']);
    expect(
      modelsOf(claude, {
        models: {
          'claude-code': [
            'claude-opus-5-5',
            { id: 'sonnet', label: 'Sonnet, fast' },
            { id: 'a b' },
          ],
        },
      }),
    ).toEqual([
      { id: 'claude-opus-5-5', label: 'claude-opus-5-5' },
      { id: 'sonnet', label: 'Sonnet, fast' },
    ]);
    expect(modelsOf(claude, { models: { other: [] } })).toEqual(claude.models);
  });

  it('runs on one job per model, the default when it is not offered', () => {
    expect(jobId('ask', undefined)).toBe('ask');
    expect(jobId('ask', 'opus')).toBe('ask@opus');
    expect(offered(['opus'], 'opus')).toBe('opus');
    expect(offered(['opus'], 'gone')).toBeUndefined();
  });

  describe('on the page', () => {
    let served: Served;
    let token: string;
    const root = sampleProject();
    const call = (path: string, body?: unknown) =>
      fetch(new URL(path, served.url), {
        ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
        headers: { 'cockpit-token': token, 'content-type': 'application/json' },
      });

    beforeAll(async () => {
      served = await serve({
        root,
        port: 0,
        agent: claude,
        models: [{ id: 'opus', label: 'Opus' }],
        webDir: mkdtempSync(join(tmpdir(), 'drillme-web-')),
        stateDirectory: mkdtempSync(join(tmpdir(), 'drillme-state-')),
      });
      token = new URL(served.link).hash.replace('#cockpit=', '');
    });
    afterAll(() => served?.close());

    it('offers the list, keeps the choice per agent, and refuses a model not offered', async () => {
      const first = (await (await call('/api/status')).json()) as StatusView;
      expect(first.models).toEqual([{ id: 'opus', label: 'Opus' }]);
      expect(first.model).toBeUndefined();

      const chosen = (await (await call('/api/model', { model: 'opus' })).json()) as StatusView;
      expect(chosen.model).toBe('opus');
      const settings = JSON.parse(
        readFileSync(join(root, 'drillme/.learner/settings.json'), 'utf8'),
      );
      expect(settings.models).toEqual({ 'claude-code': 'opus' });

      expect((await call('/api/model', { model: 'haiku' })).status).toBe(404);
      const back = (await (await call('/api/model', { model: null })).json()) as StatusView;
      expect(back.model).toBeUndefined();
    });
  });
});

describe('notes beside the code', () => {
  const lines = ['function f() {', '  const a = 1;', '  const b = 2;', '  return a + b;', '}'];

  it('finds a part by its text, in order, a line or a range', () => {
    expect(findPart(lines, 'const a', 'const b')).toEqual({ from: 2, to: 3 });
    expect(findPart(lines, 'return')).toEqual({ from: 4, to: 4 });
    expect(findPart(lines, 'const', '', 2)).toEqual({ from: 3, to: 3 });
    expect(findPart(lines, 'const a', '', 3)).toEqual({ from: 2, to: 2 });
    expect(findPart(lines, 'gone')).toBeUndefined();
    expect(findPart(lines, 'return', 'const a')).toBeUndefined();
  });

  it('shows the parts found, and check names the ones whose text is gone', async () => {
    const dir = sampleProject();
    const file = join(dir, 'drillme/lessons/where-events-go.md');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        "The server's only entry point. It throws when the name is missing.\n",
        `The server's only entry point.
::part{from="if (!body.name)"}
No name: it throws.
::part{from="store.add(" to="return 1"}
It hands the event to the store.
::part{from="not in the code"}
Lost.
`,
      ),
    );
    const course = await loadCourse(dir);
    const lesson = course.lessons.get('lesson.where-events-go');
    if (lesson === undefined) throw new Error('no lesson');
    const tour = (await renderLesson(course, lesson)).blocks.find(
      (b): b is CodeTourBlock => b.kind === 'code-tour',
    );
    const stop = tour?.stops[0];
    expect(stop?.noteHtml).toBe("<p>The server's only entry point.</p>");
    const code = stop?.code.split('\n') ?? [];
    expect(stop?.parts?.map((p) => code.slice(p.from - 1, p.to).map((l) => l.trim()))).toEqual([
      ["if (!body.name) throw new Error('An event needs a name.');"],
      ['store.add({ name: body.name, at: Date.now() });', 'return 1;'],
    ]);
    expect(stop?.parts?.[0]?.noteHtml).toBe('<p>No name: it throws.</p>');
    expect(stop?.lost).toEqual(['"not in the code"']);

    const asked = linesAsked(tour ? [tour] : [], tour?.id ?? '', { stop: 0, from: 3, to: 4 });
    const first = (stop?.startLine ?? 0) + 2;
    expect(asked?.about).toBe(`src/server.ts:${first}–${first + 1}`);
    expect(asked?.paragraph.split('\n').slice(2)).toEqual(code.slice(2, 4));
    expect(asked?.refs).toEqual(['unit.server']);
    expect(
      linesAsked(tour ? [tour] : [], tour?.id ?? '', { stop: 0, from: 3, to: 99 }),
    ).toBeUndefined();

    const findings = await checkCourse(course);
    expect(findings.some((f) => f.message.includes('with no notes beside them'))).toBe(false);
    expect(findings.some((f) => f.message.includes('the part "not in the code"'))).toBe(true);
  });

  it('notes a long stop with no parts, until it has some or says parts=none', async () => {
    const dir = sampleProject();
    const file = join(dir, 'drillme/lessons/where-events-go.md');
    const long = Array.from({ length: 12 }, (_, i) => `  // line ${i}`).join('\n');
    const server = join(dir, 'src/server.ts');
    writeFileSync(
      server,
      readFileSync(server, 'utf8').replace(
        "  if (method === 'POST'",
        `${long}\n  if (method === 'POST'`,
      ),
    );
    const noted = async () =>
      (await checkCourse(await loadCourse(dir))).some(
        (f) => f.message.includes('unit.server#handle') && f.message.includes('no notes beside'),
      );
    expect(await noted()).toBe(true);
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        '::stop{anchor=unit.server#handle}',
        '::stop{anchor=unit.server#handle parts=none}',
      ),
    );
    expect(await noted()).toBe(false);
  });
});
