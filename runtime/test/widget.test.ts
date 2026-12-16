import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGENTS } from '../src/agents.js';
import { checkCourse } from '../src/authoring/check.js';
import { checkWidget, findBrowser } from '../src/authoring/widget-check.js';
import { renderLesson } from '../src/course/lesson.js';
import { loadCourse } from '../src/course/load.js';
import { readWidgetFile, widgetProblems } from '../src/course/widget.js';
import { type Served, serve } from '../src/server/app.js';
import type { LessonView, WidgetBlock } from '../src/shared/types.js';
import { sampleProject } from './helpers.js';

const COUNTER = `<!doctype html>
<html><head><meta charset="utf-8">
<style>body { margin: 0; font-family: var(--font); color: var(--text); background: var(--surface); }</style>
<script src="/drillme-widget.js"></script>
</head><body>
<p>Events kept: <b id="count">0</b></p>
<button id="add">Add an event</button>
<script>
  let count = 0;
  drillme.start((data) => {
    count = data.start;
    document.getElementById('count').textContent = count;
    document.getElementById('add').onclick = () => {
      count += 1;
      document.getElementById('count').textContent = count;
      drillme.emit('added', { count });
    };
    drillme.ready();
  });
</script>
</body></html>
`;

const CHECK = {
  steps: [
    { click: '#add' },
    { expect: { event: 'added', detail: { count: 3 } } },
    { expect: { text: ['#count', '3'] } },
    { shot: 'added' },
  ],
};

/** The sample course, with a counter widget in its lesson. */
function withWidget(page = COUNTER, check: unknown = CHECK): string {
  const dir = sampleProject();
  const folder = join(dir, 'drillme', 'widgets', 'counter');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'index.html'), page);
  writeFileSync(join(folder, 'check.json'), JSON.stringify(check));
  const lesson = join(dir, 'drillme', 'lessons', 'where-events-go.md');
  writeFileSync(
    lesson,
    `${readFileSync(lesson, 'utf8')}
:::widget[Count the events]{id=counter}
\`\`\`json
{ "start": 2 }
\`\`\`
Each click is one :ref[store]{to=unit.store} call.
:::
`,
  );
  return dir;
}

const widgetOf = (view: LessonView) =>
  view.blocks.find((block): block is WidgetBlock => block.kind === 'widget');

describe('custom widgets', () => {
  it('renders as a frame with its data, its caption and its version', async () => {
    const course = await loadCourse(withWidget());
    const lesson = course.lessons.get('lesson.where-events-go');
    if (lesson === undefined) throw new Error('no lesson');
    const block = widgetOf(await renderLesson(course, lesson));
    expect(block).toMatchObject({
      widget: 'counter',
      title: 'Count the events',
      data: { start: 2 },
      refs: ['unit.store'],
    });
    expect(block?.src).toMatch(/^\/widgets\/counter\/index\.html\?v=[0-9a-f]{10}$/);
    expect(block?.problem).toBeUndefined();
    expect(block?.text).toContain('It starts from: {"start":2}');
    expect(await checkCourse(course)).not.toContainEqual(
      expect.objectContaining({ level: 'error' }),
    );
  });

  it('tells what is wrong without running it', async () => {
    const dir = withWidget(
      '<html><script src="https://cdn.example.com/d3.js"></script><svg xmlns="http://www.w3.org/2000/svg"></svg></html>',
    );
    const folder = join(dir, 'drillme');
    writeFileSync(join(folder, 'widgets', 'counter', 'tool.exe'), 'x');
    expect(await widgetProblems(folder, 'counter')).toEqual([
      'index.html does not load the bridge: <script src="/drillme-widget.js">.',
      'index.html names an address outside the widget (https://cdn.example.com/d3.js): a widget has no network; bundle what it needs.',
      'tool.exe: a .exe is not served to a widget.',
    ]);
    expect(await widgetProblems(folder, 'nope')).toEqual([
      'No widget folder drillme/widgets/nope/.',
    ]);
    const findings = await checkCourse(await loadCourse(dir));
    expect(findings.filter((f) => f.where === 'widgets/counter')).toHaveLength(3);
  });

  describe('served', () => {
    let served: Served;
    const root = withWidget();
    beforeAll(async () => {
      served = await serve({
        root,
        port: 0,
        agent: AGENTS[0] as (typeof AGENTS)[number],
        webDir: mkdtempSync(join(tmpdir(), 'drillme-web-')),
        stateDirectory: mkdtempSync(join(tmpdir(), 'drillme-state-')),
      });
    });
    afterAll(() => served?.close());

    it('serves its files sandboxed, and the bridge, without the token', async () => {
      const page = await fetch(new URL('/widgets/counter/index.html', served.url));
      expect(page.status).toBe(200);
      expect(page.headers.get('content-security-policy')).toContain('sandbox allow-scripts');
      expect(page.headers.get('content-security-policy')).toContain("connect-src 'none'");
      const bridge = await fetch(new URL('/drillme-widget.js', served.url));
      expect(await bridge.text()).toContain('window.drillme');
      expect((await fetch(new URL('/widgets/Counter/index.html', served.url))).status).toBe(404);
      const folder = join(root, 'drillme');
      expect(await readWidgetFile(folder, '/widgets/counter/../../state.json')).toBeUndefined();
      expect(await readWidgetFile(folder, '/widgets/counter/%2e%2e/x.html')).toBeUndefined();
      expect(await readWidgetFile(folder, '/widgets/counter/index.html')).toBeDefined();
    });
  });

  const browser = findBrowser();
  describe.skipIf(browser === undefined)('checked in a browser', () => {
    it('passes when it is ready and plays its check.json', async () => {
      const check = await checkWidget(withWidget(), 'counter');
      expect(check).toMatchObject({ run: 'done', ready: true, errors: [], ok: true });
      expect(check.steps.every((step) => step.ok)).toBe(true);
      expect(check.shots).toEqual([
        'drillme/.work/widgets/counter/first.png',
        'drillme/.work/widgets/counter/added.png',
        'drillme/.work/widgets/counter/last.png',
        'drillme/.work/widgets/counter/dark.png',
      ]);
    }, 60_000);

    it('fails on a script error, a missing event, or a widget never ready', async () => {
      const broken = COUNTER.replace('count += 1;', 'count += 1; undefinedThing();');
      const check = await checkWidget(withWidget(broken), 'counter');
      expect(check.ok).toBe(false);
      expect(check.errors.join(' ')).toContain('undefinedThing');
      expect(check.steps[1]).toMatchObject({ ok: false });

      const silent = await checkWidget(
        withWidget(COUNTER.replace('drillme.ready();', '')),
        'counter',
      );
      expect(silent).toMatchObject({ ready: false, ok: false });
    }, 60_000);

    it('cannot reach the network', async () => {
      const fetching = COUNTER.replace(
        'drillme.ready();',
        "fetch('/api/course').then(() => drillme.emit('reached'), () => drillme.emit('blocked')); drillme.ready();",
      );
      const check = await checkWidget(
        withWidget(fetching, { steps: [{ expect: { event: 'blocked' } }] }),
        'counter',
      );
      expect(check.steps[0]).toMatchObject({ ok: true });
    }, 60_000);
  });
});
