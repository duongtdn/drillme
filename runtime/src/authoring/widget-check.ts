import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { renderLesson } from '../course/lesson.js';
import { loadCourse } from '../course/load.js';
import {
  BRIDGE_JS,
  readWidgetFile,
  WIDGET_HEADERS,
  widgetFiles,
  widgetProblems,
} from '../course/widget.js';

/** One step of a widget's `check.json`, played inside its frame. */
const step = z.union([
  z.object({ click: z.string() }).strict(),
  z.object({ fill: z.tuple([z.string(), z.string()]) }).strict(),
  z.object({ press: z.string() }).strict(),
  z.object({ drag: z.tuple([z.string(), z.number(), z.number()]) }).strict(),
  z.object({ wait: z.number().max(5000) }).strict(),
  z
    .object({
      expect: z.union([
        z.object({ event: z.string(), detail: z.record(z.string(), z.unknown()).optional() }),
        z.object({ text: z.tuple([z.string(), z.string()]) }),
      ]),
    })
    .strict(),
  z.object({ shot: z.string().regex(/^[a-z0-9-]+$/) }).strict(),
]);
type Step = z.infer<typeof step>;

export const checkFile = z.object({
  /** The data to start from; else the first lesson's that shows the widget. */
  data: z.unknown().optional(),
  steps: z.array(step).max(60),
});

export interface StepResult {
  step: Step;
  ok: boolean;
  message?: string;
}

export interface WidgetCheck {
  widget: string;
  /** What is wrong without running it. */
  problems: string[];
  run: 'done' | 'skipped';
  /** Why the run was skipped. */
  reason?: string;
  browser?: string;
  /** Whether the widget said it was ready, within five seconds. */
  ready?: boolean;
  /** Script errors and blocked loads in the widget. */
  errors: string[];
  steps: StepResult[];
  /** Screenshots, from the project's root. */
  shots: string[];
  ok: boolean;
}

/** The light theme, as the page gives it; the last shot is taken in the dark one. */
const LIGHT = {
  '--ground': '#f6f9f8',
  '--surface': '#ffffff',
  '--surface-2': '#edf3f1',
  '--border': '#dce5e2',
  '--text': '#1b2826',
  '--muted': '#56665f',
  '--mint': '#7fd1b4',
  '--on-mint': '#0c2620',
  '--mint-text': '#1f7358',
  '--mint-soft': '#e2f4ee',
  '--mint-line': '#a9dccb',
  '--ok': '#2e9c77',
  '--code': '#f9fbfa',
  '--warn': '#9a5b1e',
  '--warn-soft': '#fbf0e4',
  '--radius': '8px',
  '--font': 'system-ui, sans-serif',
  '--mono': 'ui-monospace, monospace',
};
const DARK = {
  ...LIGHT,
  '--ground': '#111716',
  '--surface': '#171f1d',
  '--surface-2': '#1f2926',
  '--border': '#2b3733',
  '--text': '#e3ece9',
  '--muted': '#97a8a3',
  '--mint-text': '#7fd8b8',
  '--mint-soft': '#183229',
  '--mint-line': '#2f5e50',
  '--ok': '#7fd1b4',
  '--code': '#141b19',
  '--warn': '#e8b98a',
  '--warn-soft': '#2e2419',
};

/** The page that holds the widget, as the lesson does: a sandboxed frame, the same messages. */
function hostPage(id: string, data: unknown): string {
  const json = (value: unknown) => JSON.stringify(value ?? null).replace(/</g, '\\u003c');
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${id}</title></head>
<body style="margin:0;padding:16px;background:${LIGHT['--ground']}">
<iframe id="widget" sandbox="allow-scripts" src="/widgets/${id}/index.html"
  style="display:block;width:760px;height:320px;border:0"></iframe>
<script>
window.__events = []; window.__errors = []; window.__ready = false;
const frame = document.getElementById('widget');
const theme = { vars: ${json(LIGHT)}, dark: false };
window.__dark = () => {
  document.body.style.background = '${DARK['--ground']}';
  frame.contentWindow.postMessage({ drillme: 1, type: 'theme', theme: { vars: ${json(DARK)}, dark: true } }, '*');
};
addEventListener('message', (event) => {
  const m = event.data;
  if (event.source !== frame.contentWindow || !m || m.drillme !== 1) return;
  if (m.type === 'hello') frame.contentWindow.postMessage({ drillme: 1, type: 'init', data: ${json(data)}, theme }, '*');
  else if (m.type === 'ready') window.__ready = true;
  else if (m.type === 'resize') frame.style.height = Math.min(Math.max(m.height, 80), 2000) + 'px';
  else if (m.type === 'error') window.__errors.push(String(m.message));
  else window.__events.push(m);
});
</script>
</body></html>`;
}

/** A Chrome or Chromium on this machine: DRILLME_CHROME, Playwright's, or a usual place. */
export function findBrowser(): string | undefined {
  const named = process.env.DRILLME_CHROME;
  if (named) return existsSync(named) ? named : undefined;
  const places = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  const found = places.find((place) => existsSync(place));
  if (found !== undefined) return found;
  // A browser Playwright installed.
  const cache = join(homedir(), '.cache', 'ms-playwright');
  try {
    for (const dir of readdirSync(cache)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse()) {
      for (const sub of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const path = join(cache, dir, sub);
        if (existsSync(path)) return path;
      }
    }
  } catch {
    // None.
  }
  return undefined;
}

const matches = (detail: unknown, wanted: Record<string, unknown>): boolean =>
  detail !== null &&
  typeof detail === 'object' &&
  Object.entries(wanted).every(
    ([key, value]) =>
      JSON.stringify((detail as Record<string, unknown>)[key]) === JSON.stringify(value),
  );

/**
 * Checks a widget: what can be told without running it, then, when a
 * browser is found, a run as the lesson shows it: it must say it is ready
 * within five seconds, raise no script error, and pass its `check.json`.
 * Screenshots go to `drillme/.work/widgets/<id>/`.
 */
export async function checkWidget(
  root: string,
  id: string,
  options: { lesson?: string; browser?: string } = {},
): Promise<WidgetCheck> {
  const course = await loadCourse(root);
  const folder = course.folder;
  const result: WidgetCheck = {
    widget: id,
    problems: await widgetProblems(folder, id),
    run: 'skipped',
    errors: [],
    steps: [],
    shots: [],
    ok: false,
  };
  const files = await widgetFiles(folder, id);
  if (!files.includes('index.html')) {
    result.reason = 'there is no page to run';
    return result;
  }

  let plan: z.infer<typeof checkFile> = { steps: [] };
  if (files.includes('check.json')) {
    try {
      const parsed = checkFile.safeParse(
        JSON.parse(await readFile(join(folder, 'widgets', id, 'check.json'), 'utf8')),
      );
      if (parsed.success) plan = parsed.data;
      else result.problems.push(`check.json: ${parsed.error.issues[0]?.message ?? 'not valid'}.`);
    } catch (error) {
      result.problems.push(`check.json is not valid JSON: ${(error as Error).message}.`);
    }
  }
  let data = plan.data;
  if (data === undefined) {
    for (const lesson of course.lessons.values()) {
      if (options.lesson !== undefined && lesson.id !== options.lesson) continue;
      const view = await renderLesson(course, lesson);
      const block = view.blocks.find((b) => b.kind === 'widget' && b.widget === id);
      if (block?.kind === 'widget') {
        data = block.data;
        break;
      }
    }
  }

  const browser = options.browser ?? findBrowser();
  if (browser === undefined) {
    result.reason = 'no Chrome or Chromium found (set DRILLME_CHROME to one)';
    result.ok = result.problems.length === 0;
    return result;
  }
  result.browser = browser;

  const server = createServer((request, response) => {
    const path = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/');
    if (path === '/') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(hostPage(id, data));
    } else if (path === '/drillme-widget.js') {
      response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
      response.end(BRIDGE_JS);
    } else {
      void readWidgetFile(folder, path).then((found) => {
        if (found === undefined) {
          response.writeHead(404);
          response.end();
        } else {
          response.writeHead(200, { 'content-type': found.type, ...WIDGET_HEADERS });
          response.end(found.body);
        }
      });
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const shots = join(folder, '.work', 'widgets', id);
  await mkdir(shots, { recursive: true });

  const { chromium } = await import('playwright-core');
  const instance = await chromium.launch({ executablePath: browser });
  try {
    const page = await instance.newPage({ viewport: { width: 800, height: 900 } });
    page.on('pageerror', (error) => result.errors.push(error.message));
    await page.goto(`http://127.0.0.1:${port}/`);
    result.run = 'done';
    result.ready = await page
      .waitForFunction(() => (globalThis as unknown as { __ready: boolean }).__ready, null, {
        timeout: 5000,
      })
      .then(
        () => true,
        () => false,
      );
    const widget = page.frameLocator('#widget');
    const shot = async (name: string) => {
      const path = join(shots, `${name}.png`);
      await page.locator('#widget').screenshot({ path });
      result.shots.push(relative(root, path));
    };
    await page.waitForTimeout(300);
    await shot('first');
    let seen = 0;
    for (const item of result.ready ? plan.steps : []) {
      const outcome: StepResult = { step: item, ok: true };
      try {
        if ('click' in item) await widget.locator(item.click).first().click({ timeout: 3000 });
        else if ('fill' in item)
          await widget.locator(item.fill[0]).first().fill(item.fill[1], { timeout: 3000 });
        else if ('press' in item) await page.keyboard.press(item.press);
        else if ('wait' in item) await page.waitForTimeout(item.wait);
        else if ('shot' in item) await shot(item.shot);
        else if ('drag' in item) {
          const [selector, dx, dy] = item.drag;
          const box = await widget.locator(selector).first().boundingBox({ timeout: 3000 });
          if (box === null) throw new Error(`${selector} is not on screen`);
          const x = box.x + box.width / 2;
          const y = box.y + box.height / 2;
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + dx, y + dy, { steps: 8 });
          await page.mouse.up();
        } else if ('event' in item.expect) {
          const wanted = item.expect;
          const found = await page
            .waitForFunction(
              ({ from, name, detail }) => {
                const events = (
                  globalThis as unknown as { __events: { name?: string; detail?: unknown }[] }
                ).__events;
                const index = events.findIndex(
                  (event, at) =>
                    at >= from &&
                    event.name === name &&
                    (detail === undefined ||
                      (event.detail !== null &&
                        typeof event.detail === 'object' &&
                        Object.entries(detail).every(
                          ([key, value]) =>
                            JSON.stringify((event.detail as Record<string, unknown>)[key]) ===
                            JSON.stringify(value),
                        ))),
                );
                return index < 0 ? false : index + 1;
              },
              { from: seen, name: wanted.event, detail: wanted.detail },
              { timeout: 3000 },
            )
            .then(
              (handle) => handle.jsonValue() as Promise<number>,
              () => 0,
            );
          if (found === 0) {
            const events = (await page.evaluate(
              () =>
                (globalThis as unknown as { __events: { name?: string; detail?: unknown }[] })
                  .__events,
            )) as { name?: string; detail?: unknown }[];
            const since = events.slice(seen).map((event) => event.name);
            const close = events.slice(seen).find((event) => event.name === wanted.event);
            throw new Error(
              close !== undefined &&
                wanted.detail !== undefined &&
                !matches(close.detail, wanted.detail)
                ? `"${wanted.event}" came with ${JSON.stringify(close.detail)}`
                : `no "${wanted.event}" event (since the last check: ${since.join(', ') || 'none'})`,
            );
          }
          seen = found;
        } else {
          const [selector, text] = item.expect.text;
          const shown = await widget.locator(selector).first().textContent({ timeout: 3000 });
          if (!(shown ?? '').includes(text)) {
            throw new Error(`${selector} shows "${(shown ?? '').trim().slice(0, 120)}"`);
          }
        }
      } catch (error) {
        outcome.ok = false;
        outcome.message = (error as Error).message.split('\n')[0] ?? '';
      }
      result.steps.push(outcome);
      if (!outcome.ok) break;
    }
    await shot('last');
    await page.evaluate(() => (globalThis as unknown as { __dark: () => void }).__dark());
    await page.waitForTimeout(300);
    await shot('dark');
    result.errors.push(
      ...((await page.evaluate(
        () => (globalThis as unknown as { __errors: string[] }).__errors,
      )) as string[]),
    );
  } finally {
    await instance.close();
    server.close();
  }
  if (!result.ready) result.reason = 'it never said it was ready (call drillme.ready())';
  result.ok =
    result.problems.length === 0 &&
    result.ready === true &&
    result.errors.length === 0 &&
    result.steps.every((s) => s.ok);
  return result;
}

/** A check's result, in words. */
export function describeCheck(check: WidgetCheck): string[] {
  const lines = [`Widget ${check.widget}: ${check.ok ? 'passes' : 'fails'}.`];
  for (const problem of check.problems) lines.push(`  ✗ ${problem}`);
  if (check.run === 'skipped') {
    lines.push(`  Not run: ${check.reason ?? 'skipped'}.`);
    return lines;
  }
  lines.push(`  ${check.ready ? '✓' : '✗'} ready${check.ready ? '' : `: ${check.reason}`}`);
  for (const error of check.errors) lines.push(`  ✗ script: ${error}`);
  check.steps.forEach((s, index) => {
    lines.push(
      `  ${s.ok ? '✓' : '✗'} step ${index + 1} ${JSON.stringify(s.step)}${s.message ? `: ${s.message}` : ''}`,
    );
  });
  lines.push(`  Screenshots: ${check.shots.join(', ')}`);
  return lines;
}

/** `drillme widget check <id>`. */
export async function widgetCommand(argv: string[]): Promise<number> {
  let values: { dir?: string; lesson?: string; json?: boolean };
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        dir: { type: 'string' },
        lesson: { type: 'string' },
        json: { type: 'boolean' },
      },
    }));
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  const [command, id] = positionals;
  if (command !== 'check' || id === undefined) {
    console.error('Usage: drillme widget check <id> [--lesson <id>] [--json] [--dir <project>]');
    return 2;
  }
  const options: { lesson?: string } = {};
  if (values.lesson !== undefined) options.lesson = values.lesson;
  const check = await checkWidget(resolve(values.dir ?? '.'), id, options);
  console.log(values.json ? JSON.stringify(check, null, 2) : describeCheck(check).join('\n'));
  return check.ok ? 0 : 1;
}
