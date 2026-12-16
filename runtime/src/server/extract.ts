import { type Cockpit, isCockpitError, type Job, type Session } from '@duongtdn/agent-cockpit';
import { claudeCode } from '@duongtdn/agent-cockpit/claude-code';
import { z } from 'zod';
import type { Course } from '../course/load.js';
import {
  type Conversation,
  EXTRACT_RULES,
  type Extraction,
  extractionMaterial,
  type Harvest,
} from '../learner/harvest.js';
import type { ServerEvent } from '../shared/types.js';
import type { channel } from './channel.js';

export const extractArgs = z.object({ source: z.string().min(1).max(300) });

/** How long a conversation stays quiet before it is harvested. */
export const QUIET_MS = 15 * 60 * 1000;
/** At most this many extractions run at once, so that Ask keeps its sessions. */
const AT_ONCE = 2;

const keyOf = (source: string) => `extract-${source.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

export function extractPrompt(material: string): string {
  return [
    'Use these rules to harvest a conversation of a learner of this project, from its real code.',
    '',
    EXTRACT_RULES,
    '',
    material,
    '',
    'Give the candidates with the channel tool `candidates`, with this source id, then end your turn.',
  ].join('\n');
}

export interface ExtractDeps {
  course: () => Course;
  harvest: Harvest;
  emit: (event: ServerEvent) => void;
  quietMs?: number;
}

/**
 * Harvest's extraction: a read-only run per conversation, after it has been
 * quiet a while, or at once when the learner opens "What I asked".
 */
export class ExtractService {
  #cockpit: Cockpit<typeof channel> | undefined;
  readonly #deps: ExtractDeps;
  readonly #timers = new Map<string, NodeJS.Timeout>();
  readonly #queue: string[] = [];
  readonly #running = new Set<string>();
  /** The material of each run, by source, for its prompt. */
  readonly #material = new Map<string, string>();
  readonly #delivered = new Set<string>();

  constructor(deps: ExtractDeps) {
    this.#deps = deps;
  }

  job(): Job {
    return {
      id: 'extract',
      title: "Harvest a learner's conversation",
      args: extractArgs,
      key: ({ source }: z.infer<typeof extractArgs>) => keyOf(source),
      prompt: ({ source }: z.infer<typeof extractArgs>) =>
        extractPrompt(this.#material.get(source) ?? `Source: ${source}`),
      driver: claudeCode.job({
        permissionMode: 'dontAsk',
        permissions: { allow: ['Read', 'Grep', 'Glob'] },
      }),
    } as Job;
  }

  attach(cockpit: Cockpit<typeof channel>): void {
    this.#cockpit = cockpit;
    cockpit.channel.on('candidates', (call) => {
      void this.#received(call.session?.key, call.input);
    });
    cockpit.sessions.follow((sessions) => {
      for (const session of sessions) void this.#sessionChanged(session);
    });
  }

  /** A conversation moved: harvest it once it has been quiet a while. */
  touched(source: string): void {
    clearTimeout(this.#timers.get(source));
    const timer = setTimeout(() => {
      this.#timers.delete(source);
      void this.now(source);
    }, this.#deps.quietMs ?? QUIET_MS);
    timer.unref?.();
    this.#timers.set(source, timer);
  }

  /** Harvest a conversation now, if it has turns not harvested yet. */
  async now(source: string): Promise<void> {
    clearTimeout(this.#timers.get(source));
    this.#timers.delete(source);
    const stale = await this.#deps.harvest.stale(this.#deps.course());
    const conversation = stale.find((c) => c.source === source);
    if (conversation !== undefined) await this.#enqueue(conversation);
  }

  /** Harvest every conversation with turns not harvested yet: "What I asked" opened. */
  async catchUp(): Promise<void> {
    for (const conversation of await this.#deps.harvest.stale(this.#deps.course())) {
      clearTimeout(this.#timers.get(conversation.source));
      this.#timers.delete(conversation.source);
      await this.#enqueue(conversation);
    }
  }

  async #enqueue(conversation: Conversation): Promise<void> {
    const source = conversation.source;
    if (this.#running.has(source) || this.#queue.includes(source)) return;
    await this.#deps.harvest.extracting(conversation);
    this.#deps.emit({ type: 'harvest' });
    this.#queue.push(source);
    this.#next();
  }

  #next(): void {
    const cockpit = this.#cockpit;
    while (cockpit !== undefined && this.#running.size < AT_ONCE && this.#queue.length > 0) {
      const source = this.#queue.shift() as string;
      this.#running.add(source);
      void this.#run(cockpit, source);
    }
  }

  async #run(cockpit: Cockpit<typeof channel>, source: string): Promise<void> {
    try {
      const course = this.#deps.course();
      this.#material.set(source, await extractionMaterial(course, source, course.folder));
      this.#delivered.delete(source);
      await cockpit.run('extract', { source }, { fresh: true });
      this.#delivered.add(source);
    } catch (error) {
      await this.#done(
        source,
        isCockpitError(error)
          ? `The agent could not harvest it (${error.code}).`
          : 'It could not be read.',
      );
    }
  }

  async #done(source: string, failure?: string): Promise<void> {
    if (!this.#running.delete(source)) return;
    this.#delivered.delete(source);
    this.#material.delete(source);
    if (failure !== undefined) await this.#deps.harvest.failed(source, failure);
    this.#deps.emit({ type: 'harvest' });
    await this.#cockpit?.end(keyOf(source)).catch(() => undefined);
    this.#next();
  }

  async #received(key: string | undefined, input: Extraction): Promise<void> {
    // A run harvests its own conversation only.
    if (key === undefined || key !== keyOf(input.source) || !this.#running.has(input.source))
      return;
    // The turn's end that follows is no failure.
    this.#delivered.delete(input.source);
    try {
      await this.#deps.harvest.put(this.#deps.course(), input);
      await this.#done(input.source);
    } catch {
      await this.#done(input.source, 'Its candidates could not be kept.');
    }
  }

  async #sessionChanged(session: Session): Promise<void> {
    if (!session.key.startsWith('extract-')) return;
    const source = [...this.#running].find((s) => keyOf(s) === session.key);
    if (source === undefined || !this.#delivered.has(source)) return;
    if (session.state === 'idle') {
      await this.#done(source, session.error?.message ?? 'The agent gave no candidates.');
    } else if (session.state === 'ended') {
      await this.#done(source, 'The agent stopped before it gave its candidates.');
    } else if (
      session.state === 'waiting' &&
      session.pending.some((p) => p.kind === 'terminal' && p.dialog !== undefined)
    ) {
      await this.#done(source, 'The agent needs you in a terminal first.');
    }
  }
}
