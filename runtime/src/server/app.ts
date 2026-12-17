import { createHash } from 'node:crypto';
import { readFileSync, watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { basename, dirname, extname, join, normalize, relative, resolve, sep } from 'node:path';
import { createCockpit, isCockpitError } from '@duongtdn/agent-cockpit';
import { claudeCode } from '@duongtdn/agent-cockpit/claude-code';
import { cockpitFastify } from '@duongtdn/agent-cockpit/fastify';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AgentModel, AgentRow } from '../agents.js';
import { cachedDrift } from '../course/drift.js';
import { renderLesson } from '../course/lesson.js';
import { type Course, FORMAT, loadCourse } from '../course/load.js';
import { courseView, searchIndex } from '../course/view.js';
import { BRIDGE_JS, readWidgetFile, WIDGET_HEADERS } from '../course/widget.js';
import { feedbackTarget, MOST_FEEDBACK, writeFeedback } from '../learner/feedback.js';
import { Harvest } from '../learner/harvest.js';
import { LearnerStore } from '../learner/store.js';
import type {
  AgentState,
  CheckBlock,
  FindBlock,
  ProseBlock,
  ServerEvent,
  StatusView,
  WidgetBlock,
} from '../shared/types.js';
import { AskRefused, AskService, blockText, linesAsked, MOST_QUESTION } from './ask.js';
import { channel } from './channel.js';
import { DialogueService } from './dialogue.js';
import { ExtractService } from './extract.js';
import { repoFiles } from './files.js';
import { offered } from './models.js';

/** The package's root: the nearest folder above this file with the package's `package.json`. */
function findPackageRoot(): string {
  for (let dir = import.meta.dirname; ; dir = dirname(dir)) {
    try {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name?: string };
      if (pkg.name === 'drillme') return dir;
    } catch {
      // No package here: look above.
    }
    if (dirname(dir) === dir) throw new Error('drillme: cannot find its own package.');
  }
}
const packageRoot = findPackageRoot();

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export interface ServeOptions {
  root: string;
  port: number;
  agent: AgentRow;
  /** The models offered on the page; the agent's own list when left out. */
  models?: AgentModel[];
  /** Where the built web is; the package's own by default. */
  webDir?: string;
  /** For tests: the cockpit's state folder. */
  stateDirectory?: string;
  /** How long a conversation stays quiet before it is harvested (tests shorten it). */
  quietMs?: number;
}

export interface Served {
  url: string;
  link: string;
  close(): Promise<void>;
}

/** The cockpit's name for a course: one per project folder, so two courses run side by side. */
function appName(root: string): string {
  const hash = createHash('sha256').update(root).digest('hex').slice(0, 8);
  const base =
    basename(root)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-')
      .slice(0, 40) || 'course';
  return `drillme-${base}-${hash}`;
}

/** Starts the course's server: the web, its API and the agent's cockpit. */
export async function serve(options: ServeOptions): Promise<Served> {
  const root = resolve(options.root);
  let course: Course = await loadCourse(root);
  const store = new LearnerStore(course.folder);
  const listeners = new Set<(event: ServerEvent) => void>();
  const emit = (event: ServerEvent) => {
    for (const listener of listeners) listener(event);
  };

  const models = options.models ?? options.agent.models;
  const modelIds = models.map((m) => m.id);
  let model = offered(modelIds, await store.model(options.agent.id));
  let agent: AgentState = { kind: 'ready', agent: options.agent.name, tested: true };
  const status = (): StatusView => ({
    agent,
    models,
    ...(model === undefined ? {} : { model }),
    problems: course.problems,
    runtimeFormat: FORMAT,
  });
  const setAgent = (next: AgentState) => {
    agent = next;
    emit({ type: 'status', status: status() });
  };

  const harvest = new Harvest(course.folder);
  const extract = new ExtractService({
    course: () => course,
    harvest,
    emit,
    ...(options.quietMs === undefined ? {} : { quietMs: options.quietMs }),
  });
  const ask = new AskService({
    course: () => course,
    store,
    emit,
    moved: (source) => extract.touched(source),
    models: modelIds,
    needsTrust: () => setAgent({ kind: 'needs-trust', agent: options.agent.name, directory: root }),
  });

  const dialogues = new DialogueService({
    course: () => course,
    store,
    emit,
    moved: (source, ended) => (ended ? void extract.now(source) : extract.touched(source)),
    models: modelIds,
    needsTrust: () => setAgent({ kind: 'needs-trust', agent: options.agent.name, directory: root }),
  });

  const cockpit = await createCockpit({
    name: appName(root),
    directory: root,
    driver: claudeCode({ pluginDir: join(packageRoot, 'plugin') }),
    jobs: [...ask.jobs(), ...dialogues.jobs(), extract.job()],
    channel,
    terminal: 'off',
    maxSessions: 4,
    idleTimeout: '15m',
    ...(options.stateDirectory === undefined ? {} : { stateDirectory: options.stateDirectory }),
  });
  ask.attach(cockpit);
  dialogues.attach(cockpit);
  extract.attach(cockpit);

  const checkAgent = async () => {
    const found = cockpit.status();
    if (found.agentVersion === undefined) {
      setAgent({
        kind: 'no-agent',
        agent: options.agent.name,
        reason: `${options.agent.name} was not found. ${options.agent.installAdvice}`,
      });
    } else if ((await options.agent.trusts(root)) === false) {
      setAgent({ kind: 'needs-trust', agent: options.agent.name, directory: root });
    } else {
      setAgent({
        kind: 'ready',
        agent: options.agent.name,
        version: found.agentVersion,
        tested: found.tested,
      });
    }
  };
  await checkAgent();

  // The course folder changes as lessons are built or updated: read it again.
  let reloading: NodeJS.Timeout | undefined;
  const watcher = watch(course.folder, { recursive: true }, (_event, file) => {
    if (file !== null && /^\.(learner|work)\b/.test(String(file))) return;
    clearTimeout(reloading);
    reloading = setTimeout(() => {
      loadCourse(root).then(
        (next) => {
          course = next;
          emit({ type: 'course-changed' });
        },
        (error: unknown) => console.error('drillme: could not read the course again:', error),
      );
    }, 250);
  });

  const app = Fastify({ bodyLimit: 64 * 1024 });
  await app.register(cockpitFastify(cockpit), { prefix: '/cockpit' });

  /** The origins of the page: this server's, and a development server's when one is named. */
  const origins = new Set<string>();
  if (process.env.DRILLME_DEV_ORIGIN) origins.add(process.env.DRILLME_DEV_ORIGIN);
  /** The page's own API: its token, and no other site's page. */
  const guard = (request: FastifyRequest, reply: FastifyReply): boolean => {
    if (!cockpit.verify(request.raw)) {
      void reply.code(401).send({ error: 'no-token' });
      return false;
    }
    const from = request.headers.origin;
    if (request.method !== 'GET' && from !== undefined && !origins.has(from)) {
      void reply.code(403).send({ error: 'origin' });
      return false;
    }
    return true;
  };

  app.get('/api/status', async (request, reply) => {
    if (!guard(request, reply)) return;
    return status();
  });

  app.post('/api/status/check', async (request, reply) => {
    if (!guard(request, reply)) return;
    await checkAgent();
    return status();
  });

  app.get('/api/course', async (request, reply) => {
    if (!guard(request, reply)) return;
    const view = courseView(course);
    const drift = await cachedDrift(course);
    const behind = Object.fromEntries(
      drift.repos.filter((r) => r.commits > 0).map((r) => [r.name, r.commits]),
    );
    if (Object.keys(behind).length > 0) view.behind = behind;
    return view;
  });

  app.get('/api/search', async (request, reply) => {
    if (!guard(request, reply)) return;
    return searchIndex(course);
  });

  app.get<{ Params: { id: string } }>('/api/lessons/:id', async (request, reply) => {
    if (!guard(request, reply)) return;
    const lesson = course.lessons.get(request.params.id);
    if (lesson === undefined) return reply.code(404).send({ error: 'no-lesson' });
    const view = await renderLesson(course, lesson);
    const drift = await cachedDrift(course);
    const touched = drift.lessons.find((l) => l.id === lesson.id);
    if (touched !== undefined) {
      const paths = drift.entities
        .filter((e) => touched.entities.includes(e.id))
        .flatMap((e) => e.paths);
      const repos = new Set(paths.map((p) => p.split('/')[0]));
      view.drift = {
        commits: drift.repos.filter((r) => repos.has(r.name)).reduce((n, r) => n + r.commits, 0),
        paths: [...new Set(paths)],
      };
    }
    return view;
  });

  app.get<{ Params: { id: string } }>('/api/lessons/:id/threads', async (request, reply) => {
    if (!guard(request, reply)) return;
    const lesson = course.lessons.get(request.params.id);
    const blocks = lesson === undefined ? undefined : (await renderLesson(course, lesson)).blocks;
    return ask.threadsOf(request.params.id, blocks);
  });

  app.get('/api/progress', async (request, reply) => {
    if (!guard(request, reply)) return;
    return store.progress();
  });

  const trackBody = z.object({ track: z.string().min(1) });
  app.post('/api/progress/track', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = trackBody.safeParse(request.body);
    if (!body.success || !course.tracks.some((t) => t.id === body.data.track)) {
      return reply.code(400).send({ error: 'no-track' });
    }
    return store.chooseTrack(body.data.track);
  });

  const lessonBody = z.object({
    lesson: z.string().min(1),
    what: z.enum(['opened', 'read']),
    version: z.string().max(64).optional(),
  });
  app.post('/api/progress/lesson', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = lessonBody.safeParse(request.body);
    if (!body.success || !course.lessons.has(body.data.lesson)) {
      return reply.code(400).send({ error: 'no-lesson' });
    }
    return store.mark(body.data.lesson, body.data.what, body.data.version);
  });

  const modelBody = z.object({ model: z.string().max(100).nullable() });
  app.post('/api/model', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = modelBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'bad-model' });
    const chosen = body.data.model ?? undefined;
    if (chosen !== undefined && !modelIds.includes(chosen)) {
      return reply.code(404).send({ error: 'no-model' });
    }
    await store.chooseModel(options.agent.id, chosen);
    model = chosen;
    emit({ type: 'status', status: status() });
    return status();
  });

  const askBody = z.object({
    thread: z.string().optional(),
    lesson: z.string().min(1),
    block: z.string().min(1).max(50),
    question: z.string().trim().min(1).max(MOST_QUESTION),
    /** Lines of a code tour's stop, from 1 within the stop. */
    lines: z
      .object({
        stop: z.number().int().min(0),
        from: z.number().int().min(1),
        to: z.number().int().min(1),
      })
      .optional(),
  });
  app.post('/api/ask', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = askBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'bad-question' });
    if (agent.kind !== 'ready') return reply.code(409).send({ error: agent.kind });
    const lesson = course.lessons.get(body.data.lesson);
    if (lesson === undefined) return reply.code(404).send({ error: 'no-lesson' });
    let paragraph = '';
    let refs: string[] = [];
    let kind: 'ask' | 'find' = 'ask';
    let about: string | undefined;
    let anchor: string | undefined;
    const { lines, ...asked } = body.data;
    if (body.data.thread === undefined && lines !== undefined) {
      const view = await renderLesson(course, lesson);
      const asked = linesAsked(view.blocks, body.data.block, lines);
      if (asked === undefined) return reply.code(404).send({ error: 'no-lines' });
      ({ about, paragraph, refs } = asked);
      const tour = view.blocks.find((b) => b.id === body.data.block);
      if (tour !== undefined) anchor = blockText(tour);
    } else if (body.data.thread === undefined) {
      const view = await renderLesson(course, lesson);
      const block = view.blocks.find(
        (b): b is ProseBlock | CheckBlock | FindBlock | WidgetBlock =>
          b.id === body.data.block &&
          (b.kind === 'prose' ||
            b.kind === 'predict' ||
            b.kind === 'self-check' ||
            b.kind === 'find-in-code' ||
            b.kind === 'widget'),
      );
      if (block === undefined) return reply.code(404).send({ error: 'no-block' });
      paragraph = block.text;
      anchor = blockText(block);
      refs = block.refs;
      if (block.kind === 'find-in-code') kind = 'find';
    }
    try {
      const input = {
        ...asked,
        paragraph,
        refs,
        kind,
        ...(about === undefined ? {} : { about }),
        ...(anchor === undefined ? {} : { anchor }),
        ...(model === undefined ? {} : { model }),
      };
      if (input.thread === undefined) delete input.thread;
      return await ask.ask(input as Parameters<AskService['ask']>[0]);
    } catch (error) {
      if (error instanceof AskRefused)
        return reply.code(409).send({ error: error.code, message: error.message });
      throw error;
    }
  });

  app.get('/api/harvest', async (request, reply) => {
    if (!guard(request, reply)) return;
    return harvest.view(course);
  });

  // "What I asked" opened: harvest what is left, now.
  app.post('/api/harvest/refresh', async (request, reply) => {
    if (!guard(request, reply)) return;
    if (agent.kind === 'ready') await extract.catchUp();
    return harvest.view(course);
  });

  const editBody = z.object({
    source: z.string().min(1).max(300),
    id: z.string().min(1).max(100),
    include: z.boolean().optional(),
    title: z.string().max(300).optional(),
    text: z.string().max(4000).optional(),
    dismissed: z.boolean().optional(),
  });
  app.post('/api/harvest/edit', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = editBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'bad-edit' });
    const { source, id, ...change } = body.data;
    try {
      await harvest.edit(source, id, {
        ...(change.include === undefined ? {} : { include: change.include }),
        ...(change.title === undefined ? {} : { title: change.title }),
        ...(change.text === undefined ? {} : { text: change.text }),
        ...(change.dismissed === undefined ? {} : { dismissed: change.dismissed }),
      });
    } catch {
      return reply.code(404).send({ error: 'no-candidate' });
    }
    return harvest.view(course);
  });

  const dismissBody = z.object({ lesson: z.string().min(1).max(200).optional() });
  app.post('/api/harvest/dismiss-left-out', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = dismissBody.safeParse(request.body ?? {});
    if (!body.success) return reply.code(400).send({ error: 'bad-dismiss' });
    await harvest.dismissLeftOut(course, body.data.lesson);
    return harvest.view(course);
  });

  const feedbackBody = z.object({
    target: z.string().min(1).max(200),
    text: z.string().trim().min(1).max(MOST_FEEDBACK),
  });
  app.post('/api/feedback', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = feedbackBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'bad-request' });
    const target = feedbackTarget(course, body.data.target);
    if (target === undefined) return reply.code(404).send({ error: 'no-target' });
    return { written: await writeFeedback(course, target, body.data.text) };
  });

  app.post('/api/harvest/send', async (request, reply) => {
    if (!guard(request, reply)) return;
    const sent = await harvest.send(course);
    return { ...sent, view: await harvest.view(course) };
  });

  app.get('/api/files', async (request, reply) => {
    if (!guard(request, reply)) return;
    return repoFiles(course);
  });

  app.get<{ Params: { id: string } }>('/api/dialogues/:id', async (request, reply) => {
    if (!guard(request, reply)) return;
    return (await dialogues.get(request.params.id)) ?? null;
  });

  const startBody = z.object({ lesson: z.string().min(1).max(200), fresh: z.boolean() });
  app.post<{ Params: { id: string } }>('/api/dialogues/:id/start', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = startBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: 'bad-start' });
    if (agent.kind !== 'ready') return reply.code(409).send({ error: agent.kind });
    try {
      return await dialogues.start({
        outcome: request.params.id,
        ...body.data,
        ...(model === undefined ? {} : { model }),
      });
    } catch (error) {
      if (error instanceof AskRefused)
        return reply.code(409).send({ error: error.code, message: error.message });
      throw error;
    }
  });

  const replyBody = z.object({
    reply: z.enum(['answer', 'hint', 'end']),
    text: z.string().trim().max(MOST_QUESTION),
  });
  app.post<{ Params: { id: string } }>('/api/dialogues/:id/reply', async (request, reply) => {
    if (!guard(request, reply)) return;
    const body = replyBody.safeParse(request.body);
    if (!body.success || (body.data.reply === 'answer' && body.data.text === '')) {
      return reply.code(400).send({ error: 'bad-reply' });
    }
    if (agent.kind !== 'ready') return reply.code(409).send({ error: agent.kind });
    try {
      return await dialogues.reply({ outcome: request.params.id, ...body.data });
    } catch (error) {
      if (error instanceof AskRefused)
        return reply.code(409).send({ error: error.code, message: error.message });
      throw error;
    }
  });

  // The page's live updates, as server-sent events read with fetch (it carries the token).
  app.get('/api/events', async (request, reply) => {
    if (!guard(request, reply)) return;
    const raw: ServerResponse = reply.raw;
    reply.hijack();
    raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    const send = (event: ServerEvent) => raw.write(`data: ${JSON.stringify(event)}\n\n`);
    send({ type: 'status', status: status() });
    const beat = setInterval(() => raw.write(': beat\n\n'), 20_000);
    listeners.add(send);
    request.raw.on('close', () => {
      clearInterval(beat);
      listeners.delete(send);
    });
  });

  // Custom widgets: their own files, sandboxed by their headers too (the frame
  // already is), with the bridge they load. Read without the token: a
  // sandboxed frame has none, and these are course files.
  app.get('/drillme-widget.js', async (_request, reply) =>
    reply
      .type('text/javascript; charset=utf-8')
      .header('cache-control', 'no-cache')
      .header('x-content-type-options', 'nosniff')
      .send(BRIDGE_JS),
  );
  app.get('/widgets/*', async (request, reply) => {
    const path = decodeURIComponent((request.raw.url ?? '/').split('?')[0] ?? '/');
    const found = await readWidgetFile(course.folder, path);
    if (found === undefined) return reply.code(404).send();
    return reply.type(found.type).headers(WIDGET_HEADERS).send(found.body);
  });

  // The built web: its files, and its page for any other path.
  const webDir = options.webDir ?? join(packageRoot, 'dist', 'web');
  app.get('/*', async (request, reply) => {
    const path = decodeURIComponent((request.raw.url ?? '/').split('?')[0] ?? '/');
    const file = normalize(join(webDir, path));
    const inside = !relative(webDir, file).startsWith('..') && file.startsWith(webDir + sep);
    const type = TYPES[extname(file)];
    if (inside && type !== undefined) {
      try {
        const body = await readFile(file);
        const cache = path.startsWith('/assets/')
          ? 'public, max-age=31536000, immutable'
          : 'no-cache';
        return reply.type(type).header('cache-control', cache).send(body);
      } catch {
        // Not a file: the page below.
      }
    }
    if (path.startsWith('/assets/') || path.startsWith('/api/')) return reply.code(404).send();
    try {
      return reply
        .type(TYPES['.html'] as string)
        .header('cache-control', 'no-cache')
        .send(await readFile(join(webDir, 'index.html')));
    } catch {
      return reply
        .code(500)
        .type('text/plain')
        .send('The web was not built: run `pnpm build` in runtime/.');
    }
  });

  try {
    await app.listen({ host: '127.0.0.1', port: options.port });
  } catch (error) {
    // Not served (the port taken): let nothing started keep the process alive.
    watcher.close();
    clearTimeout(reloading);
    await cockpit.close().catch(() => undefined);
    await app.close().catch(() => undefined);
    throw error;
  }
  const address = app.server.address();
  const port = typeof address === 'object' && address !== null ? address.port : options.port;
  const url = `http://127.0.0.1:${port}/`;
  origins.add(`http://127.0.0.1:${port}`);
  origins.add(`http://localhost:${port}`);

  return {
    url,
    link: cockpit.link(url),
    async close() {
      watcher.close();
      clearTimeout(reloading);
      await cockpit.close();
      await app.close();
    },
  };
}

export { isCockpitError };
