import { type Cockpit, isCockpitError, type Job, type Session } from '@duongtdn/agent-cockpit';
import { claudeCode } from '@duongtdn/agent-cockpit/claude-code';
import { z } from 'zod';
import { renderMarkdown } from '../course/lesson.js';
import type { Course } from '../course/load.js';
import type { LearnerStore } from '../learner/store.js';
import type { DialogueTurn, DialogueView, ServerEvent } from '../shared/types.js';
import { AskRefused, readingSummary, whenFree } from './ask.js';
import type { channel, Reply, Said, WrapUp } from './channel.js';
import { jobId, offered, perModel } from './models.js';

export const dialogueArgs = z.object({
  outcome: z.string().min(1).max(200),
  lesson: z.string().min(1).max(200),
});
type DialogueArgs = z.infer<typeof dialogueArgs>;

const PREFIX = 'dialogue-';
const keyOf = (outcome: string) => `${PREFIX}${outcome.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

const quote = (text: string) => `"""\n${text.replaceAll('"""', '" " "')}\n"""`;

/** What the learner's turn says, as the agent reads it. */
function learnerLine(turn: DialogueTurn): string {
  if (turn.reply === 'hint') {
    return turn.text === '' ? '(asks for a hint)' : `(asks for a hint) ${turn.text}`;
  }
  if (turn.reply === 'end') return '(ends here)';
  return turn.text;
}

/**
 * The prompt of a dialogue's run: the skill, the outcome and its target, and,
 * when the dialogue goes on, its turns so far and the learner's last reply.
 */
export function dialoguePrompt(course: Course, args: DialogueArgs, kept?: DialogueView): string {
  const outcome = course.outcomes.get(args.outcome);
  const lesson = course.lessons.get(args.lesson);
  const repos = course.state.repos.map((repo) => `- ${repo.name}: ${repo.path}`).join('\n');
  const line = (id: string, after = '') => {
    const found = course.lessons.get(id);
    return `- ${found?.title ?? id} (${id}${found === undefined ? '' : `, drillme/${found.file}`})${after}`;
  };
  // What the learner has read: this outcome's lessons up to the one they come
  // from, and the lessons of the outcomes it rests on.
  const own = outcome?.lessons ?? [];
  const reached = own.indexOf(args.lesson);
  const lessons = own
    .map((id, i) => line(id, reached >= 0 && i > reached ? ' — not read yet' : ''))
    .join('\n');
  const before = (outcome?.depends ?? [])
    .flatMap((id) => course.outcomes.get(id)?.lessons ?? [])
    .map((id) => line(id))
    .join('\n');
  const lines = [
    'Use the skill `dialogue` of the plugin drillme-runtime to help a learner of this project make one outcome of its course clear, from its real code: a mentor, not an examiner. Read only; change nothing.',
    '',
    `Dialogue: ${args.outcome}`,
    '',
    'Repositories (name: folder, from here):',
    repos,
    '',
    `The outcome: ${outcome?.title ?? args.outcome} (${args.outcome})`,
    'Its understanding target, from the course plan:',
    quote(outcome?.evidence ?? ''),
    '',
    'Its lessons:',
    lessons,
    ...(before === '' ? [] : ['', 'Read before, for the outcomes it rests on:', before]),
    '',
    `The learner comes from the lesson: ${lesson?.title ?? args.lesson} (${args.lesson})`,
    'Ask only about what these lessons teach, the ones not read yet aside: a point of the target they do not teach is for `notTaught`, not a question.',
  ];
  const turns = kept?.turns ?? [];
  if (turns.length > 0) {
    const last = turns.at(-1);
    const before = last?.role === 'learner' ? turns.slice(0, -1) : turns;
    lines.push(
      '',
      'The dialogue so far (it goes on where it stopped):',
      quote(
        before
          .map(
            (turn) =>
              `${turn.role === 'agent' ? 'You' : 'Learner'}: ${turn.role === 'agent' ? turn.text : learnerLine(turn)}`,
          )
          .join('\n\n'),
      ),
    );
    if ((kept?.threads ?? []).length > 0) {
      lines.push(
        '',
        'The points reached so far:',
        ...(kept?.threads ?? []).map((thread) => `- ${thread.point} (${thread.state})`),
      );
    }
    if (last?.role === 'learner') {
      lines.push('', "The learner's reply to your last turn:", quote(learnerLine(last)));
    }
  }
  lines.push(
    '',
    'Talk with the channel tool `say`, with this dialogue id: it waits for the learner and returns their reply; they take the time they need, and a notice that the user has not heard from you does not apply (never apologize for a pause). When they end, or every point is clear, give the wrap-up with `wrapUp` and end your turn.',
  );
  return lines.filter((line, index, all) => !(line === '' && all[index - 1] === '')).join('\n');
}

export interface DialogueDeps {
  course: () => Course;
  store: LearnerStore;
  emit: (event: ServerEvent) => void;
  needsTrust: () => void;
  /** The dialogue moved, or ended: harvest takes it in later, or now. */
  moved?: (source: string, ended: boolean) => void;
  /** The models offered, by id: one job each. */
  models?: string[];
}

/**
 * An outcome's dialogue: one cockpit session per outcome, read-only. The
 * agent speaks through the channel's `say` request and waits on it; the
 * learner's reply answers it. A dialogue whose request is gone (the session
 * ended, the server restarted) goes on in a new run given the turns so far.
 */
export class DialogueService {
  #cockpit: Cockpit<typeof channel> | undefined;
  readonly #deps: DialogueDeps;
  readonly #dialogues = new Map<string, DialogueView>();
  /** The `say` request each dialogue waits on, by outcome. */
  readonly #pending = new Map<string, string>();
  readonly #following = new Map<string, () => void>();
  /**
   * The dialogues whose last run or reply the agent took: only then does a
   * change of their session speak of the turn the learner waits for, not of
   * a session ended to start over.
   */
  readonly #delivered = new Set<string>();

  constructor(deps: DialogueDeps) {
    this.#deps = deps;
  }

  /** The jobs the cockpit is created with: one per model offered. */
  jobs(): Job[] {
    return perModel((model) => this.job(model), this.#deps.models ?? []);
  }

  /** The job on a model; none: the agent's default. */
  job(model?: string): Job {
    return {
      id: jobId('dialogue', model),
      title: 'Talk a learner through an outcome',
      args: dialogueArgs,
      key: ({ outcome }: DialogueArgs) => keyOf(outcome),
      prompt: (args: DialogueArgs) =>
        dialoguePrompt(this.#deps.course(), args, this.#dialogues.get(args.outcome)),
      driver: claudeCode.job({
        permissionMode: 'dontAsk',
        permissions: { allow: ['Read', 'Grep', 'Glob'] },
        ...(model === undefined ? {} : { model }),
      }),
    } as Job;
  }

  attach(cockpit: Cockpit<typeof channel>): void {
    this.#cockpit = cockpit;
    cockpit.channel.follow(
      'say',
      (request) => {
        void this.#said(request.id, request.session?.key, request.input);
      },
      (settled) => {
        for (const [outcome, id] of this.#pending) {
          if (id === settled.id) this.#pending.delete(outcome);
        }
      },
    );
    cockpit.channel.on('wrapUp', (call) => {
      void this.#wrappedUp(call.session?.key, call.input);
    });
    cockpit.sessions.follow((sessions) => {
      for (const session of sessions) void this.#sessionChanged(session);
    });
  }

  async get(outcome: string): Promise<DialogueView | undefined> {
    const known = this.#dialogues.get(outcome);
    if (known !== undefined) return known;
    const stored = await this.#deps.store.dialogue(outcome);
    if (stored === undefined) return undefined;
    // A turn the agent was taking when the server stopped will not come.
    if (stored.state === 'thinking' && this.#cockpit !== undefined) {
      stored.state = stored.turns.length === 0 ? 'failed' : 'waiting';
      if (stored.state === 'failed') stored.failure = 'The agent stopped before it began.';
    }
    this.#dialogues.set(outcome, stored);
    return stored;
  }

  async #save(dialogue: DialogueView): Promise<void> {
    dialogue.rev = (dialogue.rev ?? 0) + 1;
    this.#dialogues.set(dialogue.id, dialogue);
    this.#deps.emit({ type: 'dialogue', dialogue });
    await this.#deps.store.saveDialogue(dialogue);
  }

  /** Opens an outcome's dialogue: the one kept, or a new one (`fresh`: start over). */
  async start(input: {
    outcome: string;
    lesson: string;
    fresh: boolean;
    /** The model of a new dialogue; none: the agent's default. */
    model?: string;
  }): Promise<DialogueView> {
    const cockpit = this.#cockpit;
    if (cockpit === undefined) throw new Error('The cockpit is not started.');
    const course = this.#deps.course();
    if (!course.outcomes.has(input.outcome)) {
      throw new AskRefused('unknown-outcome', 'No such outcome.');
    }
    const kept = await this.get(input.outcome);
    if (kept !== undefined && !input.fresh) return kept;
    this.#pending.delete(input.outcome);
    const dialogue: DialogueView = {
      id: input.outcome,
      lesson: input.lesson,
      rev: kept?.rev ?? 0,
      turns: [],
      threads: [],
      state: 'thinking',
    };
    const model = offered(this.#deps.models ?? [], input.model);
    if (model !== undefined) dialogue.model = model;
    await this.#save(dialogue);
    this.#follow(dialogue.id);
    try {
      await this.#deliver(dialogue.id, () =>
        cockpit.run(
          this.#jobOf(dialogue),
          { outcome: dialogue.id, lesson: dialogue.lesson },
          { fresh: true },
        ),
      );
    } catch (error) {
      await this.#fail(dialogue, error);
    }
    return dialogue;
  }

  /** The job a dialogue runs on: its model's, while it is offered. */
  #jobOf(dialogue: DialogueView): string {
    return jobId('dialogue', offered(this.#deps.models ?? [], dialogue.model));
  }

  /** Runs what hands the agent its turn, and marks the turn delivered once it took it. */
  async #deliver(outcome: string, act: () => Promise<unknown>): Promise<void> {
    this.#delivered.delete(outcome);
    await act();
    this.#delivered.add(outcome);
  }

  /** The learner's reply: it answers the waiting request, or goes on in a new run. */
  async reply(input: {
    outcome: string;
    reply: Reply['reply'];
    text: string;
  }): Promise<DialogueView> {
    const cockpit = this.#cockpit;
    if (cockpit === undefined) throw new Error('The cockpit is not started.');
    const dialogue = await this.get(input.outcome);
    if (dialogue === undefined) throw new AskRefused('unknown-dialogue', 'No such dialogue.');
    if (dialogue.state === 'thinking') {
      throw new AskRefused('busy', 'The agent is still taking its turn.');
    }
    if (dialogue.state === 'ended') throw new AskRefused('ended', 'This dialogue has ended.');
    const turn: DialogueTurn = {
      role: 'learner',
      text: input.text,
      reply: input.reply,
      at: new Date().toISOString(),
    };
    const failed = dialogue.state === 'failed';
    dialogue.turns.push(turn);
    dialogue.state = 'thinking';
    delete dialogue.failure;
    await this.#save(dialogue);
    this.#follow(dialogue.id);
    const pending = this.#pending.get(dialogue.id);
    this.#pending.delete(dialogue.id);
    if (pending !== undefined && !failed) {
      try {
        await this.#deliver(dialogue.id, () =>
          cockpit.channel.respond(pending, { reply: input.reply, text: input.text }),
        );
        return dialogue;
      } catch {
        // The request was settled meanwhile: go on in a new run.
      }
    }
    try {
      await this.#deliver(dialogue.id, () =>
        whenFree(
          () =>
            cockpit.run(this.#jobOf(dialogue), { outcome: dialogue.id, lesson: dialogue.lesson }),
          10,
        ),
      );
    } catch (error) {
      if (isCockpitError(error, 'wrong-state')) {
        // A session still busy or waiting on a request this server lost: start it again.
        try {
          await this.#deliver(dialogue.id, () =>
            cockpit.run(
              this.#jobOf(dialogue),
              { outcome: dialogue.id, lesson: dialogue.lesson },
              { fresh: true },
            ),
          );
          return dialogue;
        } catch (again) {
          await this.#fail(dialogue, again);
          return dialogue;
        }
      }
      await this.#fail(dialogue, error);
    }
    return dialogue;
  }

  #outcomeOf(key: string | undefined, claimed: string): string | undefined {
    // A session speaks for its own dialogue only.
    return key !== undefined && key === keyOf(claimed) ? claimed : undefined;
  }

  async #said(id: string, key: string | undefined, input: Said): Promise<void> {
    const outcome = this.#outcomeOf(key, input.dialogue);
    if (outcome === undefined) return;
    const dialogue = await this.get(outcome);
    if (dialogue === undefined || dialogue.state === 'ended') return;
    this.#pending.set(outcome, id);
    dialogue.turns.push({
      role: 'agent',
      text: input.markdown,
      html: renderMarkdown(input.markdown),
      read: input.read.map((cite) => ({
        path: cite.path,
        ...(cite.repo === undefined ? {} : { repo: cite.repo }),
        ...(cite.line === undefined ? {} : { line: cite.line }),
      })),
      at: new Date().toISOString(),
    });
    if (input.threads.length > 0) dialogue.threads = input.threads;
    dialogue.state = 'waiting';
    await this.#save(dialogue);
    this.#deps.moved?.(`dialogue:${outcome}`, false);
  }

  async #wrappedUp(key: string | undefined, input: WrapUp): Promise<void> {
    const outcome = this.#outcomeOf(key, input.dialogue);
    if (outcome === undefined) return;
    const dialogue = await this.get(outcome);
    if (dialogue === undefined) return;
    dialogue.wrapUp = {
      html: renderMarkdown(input.markdown),
      clear: input.clear,
      secondLook: input.secondLook,
      ...(input.notTaught !== undefined && input.notTaught.length > 0
        ? { notTaught: input.notTaught }
        : {}),
    };
    dialogue.state = 'ended';
    this.#pending.delete(outcome);
    this.#unfollow(outcome);
    await this.#save(dialogue);
    this.#deps.moved?.(`dialogue:${outcome}`, true);
  }

  #follow(outcome: string): void {
    const cockpit = this.#cockpit;
    if (cockpit === undefined || this.#following.has(outcome)) return;
    const since = Date.now();
    const stop = cockpit.activity.follow(keyOf(outcome), (event) => {
      if (event.type !== 'tool-started' || Date.parse(event.at) < since - 1000) return;
      const summary = readingSummary(event.summary ?? '', this.#deps.course().root);
      if (summary !== undefined && !summary.includes('mcp__')) {
        this.#deps.emit({ type: 'reading', thread: `dialogue:${outcome}`, summary });
      }
    });
    this.#following.set(outcome, stop);
  }

  #unfollow(outcome: string): void {
    this.#following.get(outcome)?.();
    this.#following.delete(outcome);
  }

  async #sessionChanged(session: Session): Promise<void> {
    if (!session.key.startsWith(PREFIX)) return;
    const dialogue = [...this.#dialogues.values()].find((d) => keyOf(d.id) === session.key);
    if (dialogue === undefined || dialogue.state !== 'thinking') return;
    if (session.state === 'waiting') {
      const dialog = session.pending.find(
        (p) => p.kind === 'terminal' && p.dialog !== undefined,
      )?.dialog;
      if (dialog === 'trust-folder') {
        this.#deps.needsTrust();
        await this.#fail(
          dialogue,
          new AskRefused('needs-trust', 'The agent does not trust this folder yet.'),
        );
        await this.#cockpit?.end(session.key).catch(() => undefined);
      } else if (dialog === 'login' || dialog === 'onboarding') {
        await this.#fail(
          dialogue,
          new AskRefused(
            'needs-login',
            'The agent needs you to log in: run it once in a terminal.',
          ),
        );
        await this.#cockpit?.end(session.key).catch(() => undefined);
      }
    } else if (!this.#delivered.has(dialogue.id)) {
      // A session ended to start over, or the turn before: the learner's turn is still to come.
      return;
    } else if (session.state === 'idle') {
      // The turn ended with no `say`: keep what the agent said, and let the learner answer it.
      if (session.error !== undefined) {
        await this.#fail(dialogue, new AskRefused('turn-failed', session.error.message));
      } else if (session.lastMessage) {
        dialogue.turns.push({
          role: 'agent',
          text: session.lastMessage,
          html: renderMarkdown(session.lastMessage),
          at: new Date().toISOString(),
        });
        dialogue.state = 'waiting';
        this.#unfollow(dialogue.id);
        await this.#save(dialogue);
      } else {
        await this.#fail(
          dialogue,
          new AskRefused('no-turn', 'The agent ended its turn without a word.'),
        );
      }
    } else if (session.state === 'ended') {
      await this.#fail(dialogue, new AskRefused('ended', 'The agent stopped before its turn.'));
    }
  }

  async #fail(dialogue: DialogueView, error: unknown): Promise<void> {
    dialogue.state = 'failed';
    dialogue.failure =
      error instanceof AskRefused
        ? error.message
        : isCockpitError(error, 'session-cap-reached')
          ? 'The agent is busy with other questions; try again in a moment.'
          : isCockpitError(error)
            ? `The agent could not go on (${error.code}).`
            : 'The agent could not go on.';
    this.#unfollow(dialogue.id);
    await this.#save(dialogue);
  }
}
