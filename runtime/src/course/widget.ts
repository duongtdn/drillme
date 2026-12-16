import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, relative, sep } from 'node:path';

/**
 * A custom widget is a folder, `drillme/widgets/<id>/`, whose `index.html`
 * the lesson page shows in a sandboxed frame: scripts run, but with no
 * origin of their own and no network, so the widget cannot reach the page,
 * its token or the agent. Data comes in, events go out, by postMessage,
 * through the bridge script the runtime serves at `/drillme-widget.js`.
 */

export const WIDGET_ID = /^[a-z0-9][a-z0-9-]*$/;

/** The most a widget's folder may weigh. */
export const WIDGET_MAX_BYTES = 512 * 1024;

/** What a widget may load: its own files, inline code, data URLs; nothing else. */
export const WIDGET_CSP = [
  'sandbox allow-scripts',
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

/** The file types a widget may hold, with how they are served. */
export const WIDGET_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

/** The widget's side of the bridge: `window.drillme`. */
export const BRIDGE_JS = `// drillme widget bridge: data in, events out. Served by the drillme runtime.
(() => {
  const send = (type, rest) => parent.postMessage(Object.assign({ drillme: 1, type }, rest), '*');
  const starters = [];
  let init = null;
  let height = 0;
  const applyTheme = (theme) => {
    if (!theme) return;
    const root = document.documentElement;
    for (const [name, value] of Object.entries(theme.vars || {})) root.style.setProperty(name, value);
    root.dataset.theme = theme.dark ? 'dark' : 'light';
    root.style.colorScheme = theme.dark ? 'dark' : 'light';
  };
  const resize = () => {
    const next = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (next !== height) {
      height = next;
      send('resize', { height });
    }
  };
  window.addEventListener('message', (event) => {
    const message = event.data;
    if (event.source !== parent || !message || message.drillme !== 1) return;
    if (message.type === 'init') {
      init = message;
      applyTheme(message.theme);
      for (const start of starters) start(message.data, message);
    } else if (message.type === 'theme') {
      applyTheme(message.theme);
    }
  });
  window.addEventListener('error', (event) => send('error', { message: String(event.message) }));
  window.addEventListener('unhandledrejection', (event) =>
    send('error', { message: 'Unhandled rejection: ' + String(event.reason) }),
  );
  document.addEventListener('securitypolicyviolation', (event) =>
    send('error', { message: 'Blocked: ' + event.blockedURI + ' (' + event.violatedDirective + ')' }),
  );
  new ResizeObserver(resize).observe(document.documentElement);
  const plain = (value) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));
  window.drillme = {
    /** Calls fn(data) once the lesson's data is here. */
    start(fn) {
      starters.push(fn);
      if (init) fn(init.data, init);
    },
    /** The widget is drawn and answers input. */
    ready() {
      send('ready');
      resize();
    },
    /** Opens Ask under the widget, with the learner's words and what the widget shows now. */
    ask(text, state) {
      send('ask', { text: String(text == null ? '' : text), state: state === undefined ? null : JSON.stringify(state).slice(0, 2000) });
    },
    /** Something happened, for the widget's checks; the page does nothing with it. */
    emit(name, detail) {
      send('event', { name: String(name), detail: plain(detail) });
    },
  };
  send('hello');
})();
`;

/** The files of a widget, relative to its folder. */
export async function widgetFiles(folder: string, id: string): Promise<string[]> {
  const base = join(folder, 'widgets', id);
  const files: string[] = [];
  const walk = async (dir: string) => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) files.push(relative(base, path));
    }
  };
  await walk(base);
  return files;
}

/** A short hash of a widget's files: the page reloads the frame when it changes. */
export async function widgetVersion(folder: string, id: string): Promise<string> {
  const hash = createHash('sha256');
  for (const file of await widgetFiles(folder, id)) {
    hash.update(file);
    hash.update(await readFile(join(folder, 'widgets', id, file)));
  }
  return hash.digest('hex').slice(0, 10);
}

/** Namespaces are URLs that are never fetched. */
const NAMESPACE = /^https?:\/\/www\.w3\.org\//;

/**
 * What can be told of a widget without running it: its folder, its page,
 * the bridge, no address outside it, its weight. Each finding in words.
 */
export async function widgetProblems(folder: string, id: string): Promise<string[]> {
  if (!WIDGET_ID.test(id)) return [`"${id}" is not a widget id: lowercase letters, digits and -.`];
  const files = await widgetFiles(folder, id);
  if (files.length === 0) return [`No widget folder drillme/widgets/${id}/.`];
  const problems: string[] = [];
  if (!files.includes('index.html')) problems.push(`drillme/widgets/${id}/ has no index.html.`);
  if (!files.includes('check.json')) {
    problems.push(
      'It has no check.json: the steps that show it responds (`drillme widget check` plays them).',
    );
  }
  let bytes = 0;
  for (const file of files) {
    const path = join(folder, 'widgets', id, file);
    bytes += (await stat(path)).size;
    const type = extname(file).toLowerCase();
    if (WIDGET_TYPES[type] === undefined) {
      problems.push(`${file}: a ${type || 'file'} is not served to a widget.`);
      continue;
    }
    if (!['.html', '.js', '.mjs', '.css', '.svg'].includes(type)) continue;
    const text = await readFile(path, 'utf8');
    if (file === 'index.html' && !/<script[^>]+src=["']\/drillme-widget\.js["']/.test(text)) {
      problems.push('index.html does not load the bridge: <script src="/drillme-widget.js">.');
    }
    const outside = [...text.matchAll(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)<>]*/gi)]
      .map((match) => match[0])
      .filter((url) => !NAMESPACE.test(url) && !/^\/\/\s/.test(url));
    if (outside.length > 0) {
      problems.push(
        `${file} names an address outside the widget (${outside[0]}): a widget has no network; bundle what it needs.`,
      );
    }
  }
  if (bytes > WIDGET_MAX_BYTES) {
    problems.push(
      `The widget weighs ${Math.round(bytes / 1024)} KB, more than ${WIDGET_MAX_BYTES / 1024} KB.`,
    );
  }
  return problems;
}

/** A widget's file, for a URL path `/widgets/<id>/<file>`; undefined when there is none. */
export async function readWidgetFile(
  folder: string,
  urlPath: string,
): Promise<{ type: string; body: Buffer } | undefined> {
  const [, , id = '', ...rest] = urlPath.split('/');
  const base = join(folder, 'widgets', id);
  const file = normalize(join(base, ...rest));
  const type = WIDGET_TYPES[extname(file).toLowerCase()];
  if (!WIDGET_ID.test(id) || !file.startsWith(base + sep) || type === undefined) return undefined;
  try {
    return { type, body: await readFile(file) };
  } catch {
    return undefined;
  }
}

/** The headers every widget file is served with: the sandbox holds even outside the frame. */
export const WIDGET_HEADERS: Record<string, string> = {
  'cache-control': 'no-cache',
  'content-security-policy': WIDGET_CSP,
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
};
