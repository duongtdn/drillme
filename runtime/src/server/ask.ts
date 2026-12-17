import { randomBytes } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { type Cockpit, isCockpitError, type Job, type Session } from '@duongtdn/agent-cockpit';
import { claudeCode } from '@duongtdn/agent-cockpit/claude-code';
import { z } from 'zod';
import { renderMarkdown } from '../course/lesson.js';
import type { Course } from '../course/load.js';
import type { LearnerStore } from '../learner/store.js';
import type { AskThread, Block, CodeTourBlock, ServerEvent } from '../shared/types.js';
import type { Answer, channel } from './channel.js';
import { jobId, offered, perModel } from './models.js';

const THREAD = /^[a-z0-9]{12}$/;
export const MOST_QUESTION = 4000;

export const askArgs = z.object({
  thread: z.string().regex(THREAD),
  lesson: z.string().min(1).max(200),
  block: z.string().min(1).max(50),
  question: z.string().min(1).max(MOST_QUESTION),
});
type AskArgs = z.infer<typeof askArgs>;

/**
 * A thread as the server keeps it: with the paragraph its first prompt
 * quotes, and the text of the block it was asked on (`anchor`), which
 * finds the block again when the lesson is rewritten.
 */
type StoredThread = AskThread & { paragraph?: string; refs?: string[]; anchor?: string };

const shown = ({ paragraph: _p, refs: _r, anchor: _a, ...thread }: StoredThread): AskThread =>
  thread;

/** The text a block is known by, for finding it again: '' for a block no question is asked on. */
export function blockText(block: Block): string {
  switch (block.kind) {
    case 'prose':
    case 'predict':
    case 'self-check':
    case 'find-in-code':
    case 'widget':
      return block.text;
    case 'code-tour':
      return `code-tour: ${block.title} ${block.stops.map((s) => s.anchor).join(' ')}`;
    default:
      return '';
  }
}

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu) ?? []);

/** How much two texts share, from 0 to 1: their words in common over their words in all. */
function likeness(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return 0;
  let common = 0;
  for (const word of x) if (y.has(word)) common++;
  return common / (x.size + y.size - common);
}

/** The least likeness for a rewritten paragraph to still be the one asked on. */
const SAME = 0.5;

/**
 * Where a thread sits in a lesson as it is now. Block ids follow the order
 * of the lesson, so a lesson rewritten moves them: the thread follows the
 * text it was asked on — the same block if its text is the same, else the
 * block with that text, else the most like it. Undefined: no block is
 * like it any more.
 */
export function placeThread(anchor: string, block: string, blocks: Block[]): string | undefined {
  if (anchor === '') return blocks.some((b) => b.id === block) ? block : undefined;
  const same = blocks.find((b) => b.id === block);
  if (same !== undefined && blockText(same) === anchor) return block;
  const exact = blocks.find((b) => blockText(b) === anchor);
  if (exact !== undefined) return exact.id;
  let best: { id: string; score: number } | undefined;
  for (const b of blocks) {
    const text = blockText(b);
    if (text === '' || text.startsWith('code-tour: ') !== anchor.startsWith('code-tour: '))
      continue;
    const score = likeness(anchor, text);
    if (score >= SAME && (best === undefined || score > best.score)) best = { id: b.id, score };
  }
  return best?.id;
}

const keyOf = (thread: string) => `ask-${thread}`;
const threadOfKey = (key: string) => (key.startsWith('ask-') ? key.slice(4) : undefined);

const quote = (text: string) => `"""\n${text.replaceAll('"""', '" " "')}\n"""`;

/** The first prompt of a thread: the skill to use and everything it needs to know. */
export function firstPrompt(
  course: Course,
  args: AskArgs,
  paragraph: string,
  refs: string[],
  kind: 'ask' | 'find' = 'ask',
): string {
  const lesson = course.lessons.get(args.lesson);
  const repos = course.state.repos.map((repo) => `- ${repo.name}: ${repo.path}`).join('\n');
  const outcomes = (lesson?.outcomes ?? [])
    .map((id) => `- ${course.outcomes.get(id)?.title ?? id} (${id})`)
    .join('\n');
  const named = [...new Set([...refs, ...(lesson?.refs ?? [])])];
  if (kind === 'find') {
    return [
      'Use the skill `find-in-code` of the plugin drillme-runtime to judge where a learner of this project looked for something in its code. Read only; change nothing.',
      '',
      `Thread: ${args.thread}`,
      '',
      'Repositories (name: folder, from here):',
      repos,
      '',
      `Lesson: ${lesson?.title ?? args.lesson} (${args.lesson}, drillme/${lesson?.file ?? ''})`,
      '',
      'The task, and the place it asks for (never tell the learner the place):',
      quote(paragraph),
      '',
      'The place the learner gives:',
      quote(args.question),
      '',
      'Give your verdict with the channel tool `answer`, with this thread id and `verdict`, then end your turn.',
    ].join('\n');
  }
  return [
    'Use the skill `ask` of the plugin drillme-runtime to answer a learner of this project, from its real code. Read only; change nothing.',
    '',
    `Thread: ${args.thread}`,
    '',
    'Repositories (name: folder, from here):',
    repos,
    '',
    `Lesson: ${lesson?.title ?? args.lesson} (${args.lesson}, drillme/${lesson?.file ?? ''})`,
    outcomes === '' ? '' : `It teaches the learner to:\n${outcomes}`,
    '',
    'The paragraph they asked about:',
    quote(paragraph),
    '',
    named.length === 0 ? '' : `Map entities it names: ${named.join(', ')}`,
    '',
    'Their question:',
    quote(args.question),
    '',
    'Give your answer with the channel tool `answer`, with this thread id, then end your turn.',
  ]
    .filter((line, index, lines) => !(line === '' && lines[index - 1] === ''))
    .join('\n');
}

/**
 * Lines of a code tour's stop that a reader selected, as a question's
 * context: what they read as (`src/a.ts:3–7`), the lines with where they
 * are, and the entity the stop is at. Undefined when there are no such lines.
 */
export function linesAsked(
  blocks: Block[],
  block: string,
  lines: { stop: number; from: number; to: number },
): { about: string; paragraph: string; refs: string[] } | undefined {
  const tour = blocks.find((b): b is CodeTourBlock => b.id === block && b.kind === 'code-tour');
  const stop = tour?.stops[lines.stop];
  const code = stop?.code.split('\n') ?? [];
  if (stop === undefined || stop.problem !== undefined) return undefined;
  if (lines.to < lines.from || lines.to > code.length) return undefined;
  const first = stop.startLine + lines.from - 1;
  const last = stop.startLine + lines.to - 1;
  const range = first === last ? `${first}` : `${first}–${last}`;
  return {
    about: `${stop.path}:${range}`,
    paragraph: [
      `Lines ${range} of ${stop.repo}/${stop.path}, shown in the lesson's code tour "${tour?.title ?? ''}":`,
      '',
      ...code.slice(lines.from - 1, lines.to),
    ].join('\n'),
    refs: [stop.anchor.split('#')[0] ?? ''].filter((id) => id !== ''),
  };
}

export function followUpPrompt(
  thread: string,
  question: string,
  kind: 'ask' | 'find' = 'ask',
): string {
  if (kind === 'find') {
    return [
      `Thread ${thread}: the learner gives another place.`,
      quote(question),
      'Judge it as the `find-in-code` skill says, then give your verdict with the channel tool `answer`, with this thread id and `verdict`, and end your turn.',
    ].join('\n');
  }
  return [
    `Thread ${thread}: a follow-up question from the learner.`,
    quote(question),
    'Answer it as the `ask` skill says: read what it needs, then give the answer with the channel tool `answer`, with this thread id, and end your turn.',
  ].join('\n');
}

export interface AskDeps {
  course: () => Course;
  store: LearnerStore;
  emit: (event: ServerEvent) => void;
  /** Tells the status that the agent waits for the person to trust the folder. */
  needsTrust: () => void;
  /** A thread got an answer: harvest may take it in later. */
  moved?: (source: string) => void;
  /** The models offered, by id: one job each. */
  models?: string[];
}

/**
 * Inline questions: one cockpit session per thread, read-only, its answer
 * given through the channel's `answer` notice and kept in the learner's
 * conversations.
 */
export class AskService {
  #cockpit: Cockpit<typeof channel> | undefined;
  readonly #deps: AskDeps;
  readonly #threads = new Map<string, StoredThread>();
  readonly #following = new Map<string, () => void>();
  /**
   * The threads whose last question the agent took: only then does its
   * session's going idle end the turn that answers it, not the turn before.
   */
  readonly #delivered = new Set<string>();

  constructor(deps: AskDeps) {
    this.#deps = deps;
  }

  /** The jobs the cockpit is created with: one per model offered. */
  jobs(): Job[] {
    return perModel((model) => this.job(model), this.#deps.models ?? []);
  }

  /** The job on a model; none: the agent's default. */
  job(model?: string): Job {
    return {
      id: jobId('ask', model),
      title: 'Answer a question about a lesson',
      args: askArgs,
      key: ({ thread }: AskArgs) => keyOf(thread),
      prompt: (args: AskArgs) => {
        const course = this.#deps.course();
        const thread = this.#threads.get(args.thread);
        const paragraph = thread?.paragraph ?? '';
        return firstPrompt(course, args, paragraph, thread?.refs ?? [], thread?.kind);
      },
      driver: claudeCode.job({
        permissionMode: 'dontAsk',
        permissions: { allow: ['Read', 'Grep', 'Glob'] },
        ...(model === undefined ? {} : { model }),
      }),
    } as Job;
  }

  attach(cockpit: Cockpit<typeof channel>): void {
    this.#cockpit = cockpit;
    cockpit.channel.on('answer', (call) => {
      const key = call.session?.key;
      if (key === undefined) return;
      void this.#answered(key, call.input);
    });
    cockpit.sessions.follow((sessions) => {
      for (const session of sessions) void this.#sessionChanged(session);
    });
  }

  async #load(id: string): Promise<StoredThread | undefined> {
    const known = this.#threads.get(id);
    if (known !== undefined) return known;
    const stored = await this.#deps.store.thread(id);
    if (stored !== undefined) this.#threads.set(id, stored);
    return stored;
  }

  async #save(thread: StoredThread): Promise<void> {
    this.#threads.set(thread.id, thread);
    this.#deps.emit({ type: 'thread', thread: shown(thread) });
    await this.#deps.store.saveThread(thread);
  }

  /**
   * The threads of a lesson, oldest first, for a page that opens it, each
   * on the block that holds the text it was asked on now (`placeThread`),
   * or apart with that text (`earlier`) when the lesson no longer has it.
   */
  async threadsOf(lesson: string, blocks?: Block[]): Promise<AskThread[]> {
    let files: string[] = [];
    try {
      files = await readdir(join(this.#deps.store.folder, 'conversations'));
    } catch {
      return [];
    }
    const threads: AskThread[] = [];
    for (const file of files) {
      const id = file.replace(/\.json$/, '');
      if (!THREAD.test(id)) continue;
      const thread = await this.#load(id);
      if (thread?.lesson !== lesson) continue;
      if (blocks !== undefined) await this.#place(thread, blocks);
      threads.push(shown(thread));
    }
    return threads.sort((a, b) => (a.turns[0]?.at ?? '').localeCompare(b.turns[0]?.at ?? ''));
  }

  async #place(thread: StoredThread, blocks: Block[]): Promise<void> {
    const anchor = thread.anchor ?? (thread.about === undefined ? (thread.paragraph ?? '') : '');
    const placed = placeThread(anchor, thread.block, blocks);
    if (placed === undefined) {
      if (thread.earlier === undefined) {
        thread.earlier = anchor.startsWith('code-tour: ') ? (thread.about ?? anchor) : anchor;
        await this.#save(thread);
      }
    } else if (placed !== thread.block || thread.earlier !== undefined) {
      thread.block = placed;
      delete thread.earlier;
      await this.#save(thread);
    }
  }

  /** Asks a question: a new thread, or a follow-up in one. */
  async ask(input: {
    thread?: string;
    lesson: string;
    block: string;
    question: string;
    /** The paragraph's text and the map entities it names, for the first prompt. */
    paragraph: string;
    refs: string[];
    /** `find`: the learner gives a place for a find-in-code task. */
    kind?: 'ask' | 'find';
    /** What was asked about, when not the block's text (lines of code). */
    about?: string;
    /** The text of the block asked on, to find it again (`blockText`). */
    anchor?: string;
    /** The model of a new thread; none: the agent's default. */
    model?: string;
  }): Promise<AskThread> {
    const cockpit = this.#cockpit;
    if (cockpit === undefined) throw new Error('The cockpit is not started.');
    const course = this.#deps.course();
    const lesson = course.lessons.get(input.lesson);
    if (lesson === undefined) throw new AskRefused('unknown-lesson', 'No such lesson.');
    const at = new Date().toISOString();

    if (input.thread !== undefined) {
      const thread = await this.#load(input.thread);
      if (thread === undefined) throw new AskRefused('unknown-thread', 'No such thread.');
      if (thread.state === 'thinking') {
        throw new AskRefused('busy', 'The agent is still answering the last question.');
      }
      thread.turns.push({ role: 'learner', text: input.question, at });
      thread.state = 'thinking';
      delete thread.failure;
      await this.#save(thread);
      this.#follow(thread.id);
      this.#delivered.delete(thread.id);
      try {
        // The agent gives its answer just before its turn ends: wait for the turn's end.
        await whenFree(() =>
          cockpit.send(keyOf(thread.id), followUpPrompt(thread.id, input.question, thread.kind)),
        );
        this.#delivered.add(thread.id);
      } catch (error) {
        if (isCockpitError(error, 'unknown-key') || isCockpitError(error, 'unknown-job')) {
          // The cockpit forgot this thread (its state folder was cleared): start it again.
          await this.#start(cockpit, thread, input.question);
        } else {
          await this.#fail(thread, error);
        }
      }
      return shown(thread);
    }

    const id = randomBytes(9)
      .toString('base64url')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '0')
      .slice(0, 12);
    const thread: StoredThread = {
      id,
      lesson: input.lesson,
      block: input.block,
      turns: [{ role: 'learner', text: input.question, at }],
      state: 'thinking',
      paragraph: input.paragraph,
      refs: input.refs,
    };
    if (input.kind === 'find') thread.kind = 'find';
    if (input.about !== undefined) thread.about = input.about;
    if (input.anchor !== undefined) thread.anchor = input.anchor;
    const model = offered(this.#deps.models ?? [], input.model);
    if (model !== undefined) thread.model = model;
    await this.#save(thread);
    this.#follow(id);
    await this.#start(cockpit, thread, input.question);
    return shown(thread);
  }

  async #start(
    cockpit: Cockpit<typeof channel>,
    thread: AskThread,
    question: string,
  ): Promise<void> {
    this.#delivered.delete(thread.id);
    try {
      await cockpit.run(jobId('ask', offered(this.#deps.models ?? [], thread.model)), {
        thread: thread.id,
        lesson: thread.lesson,
        block: thread.block,
        question,
      });
      this.#delivered.add(thread.id);
    } catch (error) {
      await this.#fail(thread, error);
    }
  }

  #follow(id: string): void {
    const cockpit = this.#cockpit;
    if (cockpit === undefined || this.#following.has(id)) return;
    const since = Date.now();
    const stop = cockpit.activity.follow(keyOf(id), (event) => {
      if (event.type !== 'tool-started' || Date.parse(event.at) < since - 1000) return;
      const summary = readingSummary(event.summary ?? '', this.#deps.course().root);
      if (summary !== undefined) this.#deps.emit({ type: 'reading', thread: id, summary });
    });
    this.#following.set(id, stop);
  }

  #unfollow(id: string): void {
    this.#following.get(id)?.();
    this.#following.delete(id);
  }

  async #answered(key: string, input: Answer): Promise<void> {
    const id = threadOfKey(key);
    // A session answers its own thread only.
    if (id === undefined || input.thread !== id) return;
    const thread = await this.#load(id);
    if (thread === undefined) return;
    thread.turns.push({
      role: 'agent',
      text: input.markdown,
      html: renderMarkdown(input.markdown),
      read: input.read.map((cite) => {
        const c: { repo?: string; path: string; line?: number } = { path: cite.path };
        if (cite.repo !== undefined) c.repo = cite.repo;
        if (cite.line !== undefined) c.line = cite.line;
        return c;
      }),
      ...(input.verdict === undefined ? {} : { verdict: input.verdict }),
      at: new Date().toISOString(),
    });
    thread.state = 'answered';
    this.#unfollow(id);
    await this.#save(thread);
    this.#deps.moved?.(`thread:${id}`);
  }

  async #sessionChanged(session: Session): Promise<void> {
    const id = threadOfKey(session.key);
    if (id === undefined) return;
    const thread = this.#threads.get(id);
    if (thread === undefined || thread.state !== 'thinking') return;
    if (session.state === 'waiting') {
      const dialog = session.pending.find(
        (p) => p.kind === 'terminal' && p.dialog !== undefined,
      )?.dialog;
      if (dialog === 'trust-folder') {
        this.#deps.needsTrust();
        await this.#fail(
          thread,
          new AskRefused('needs-trust', 'The agent does not trust this folder yet.'),
        );
        await this.#cockpit?.end(session.key).catch(() => undefined);
      } else if (dialog === 'login' || dialog === 'onboarding') {
        await this.#fail(
          thread,
          new AskRefused(
            'needs-login',
            'The agent needs you to log in: run it once in a terminal.',
          ),
        );
        await this.#cockpit?.end(session.key).catch(() => undefined);
      }
    } else if (session.state === 'idle') {
      // The turn before the last question ended: the answer's turn is still to come.
      if (!this.#delivered.has(id)) return;
      // The turn ended with no `answer`: give what the agent said, if anything.
      if (session.error !== undefined) {
        await this.#fail(thread, new AskRefused('turn-failed', session.error.message));
      } else if (session.lastMessage) {
        await this.#answered(session.key, { thread: id, markdown: session.lastMessage, read: [] });
      } else {
        await this.#fail(thread, new AskRefused('no-answer', 'The agent ended without an answer.'));
      }
    } else if (session.state === 'ended') {
      await this.#fail(thread, new AskRefused('ended', 'The agent stopped before it answered.'));
    }
  }

  async #fail(thread: AskThread, error: unknown): Promise<void> {
    thread.state = 'failed';
    thread.failure = describe(error);
    this.#unfollow(thread.id);
    await this.#save(thread);
  }
}

/**
 * What the agent is doing, for the learner: paths relative to the project,
 * nothing for a step that says nothing (an empty summary, the skill's own name).
 */
export function readingSummary(summary: string, root: string): string | undefined {
  const text = summary.trim().replaceAll(`${root}/`, '');
  if (text === '' || /^[\w-]+:[\w-]+$/.test(text)) return undefined;
  return text;
}

/**
 * Runs an action on a session, again while the session is still finishing a
 * turn (`wrong-state`), for up to half a minute.
 */
export async function whenFree<T>(act: () => Promise<T>, tries = 30): Promise<T> {
  for (let tried = 1; ; tried++) {
    try {
      return await act();
    } catch (error) {
      if (!isCockpitError(error, 'wrong-state') || tried >= tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

export class AskRefused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A failure, in words for the learner. */
function describe(error: unknown): string {
  if (error instanceof AskRefused) return error.message;
  if (isCockpitError(error)) {
    switch (error.code) {
      case 'agent-not-found':
        return 'No coding agent was found on this machine.';
      case 'agent-too-old':
        return 'The coding agent is older than drillme supports: update it.';
      case 'session-cap-reached':
        return 'The agent is answering other questions; ask again in a moment.';
      case 'wrong-state':
        return 'The agent is still busy with this thread; ask again in a moment.';
      default:
        return `The agent could not answer (${error.code}).`;
    }
  }
  return 'The agent could not answer.';
}
