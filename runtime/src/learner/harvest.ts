import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { renderMarkdown } from '../course/lesson.js';
import type { Course } from '../course/load.js';
import type {
  AskThread,
  DialogueView,
  HarvestCandidate,
  HarvestSource,
  HarvestView,
} from '../shared/types.js';

/** A place the extraction read, as Ask cites one. */
const cited = z.object({
  repo: z.string().optional(),
  path: z.string(),
  line: z.number().int().positive().optional(),
});

/** One candidate as the extraction gives it: rewritten, about the topic, never the person. */
export const candidateInput = z.object({
  kind: z
    .enum(['qna', 'misconception', 'gap'])
    .describe(
      '`qna`: a question of general value with its answer; `misconception`: a mix-up the learner showed; `gap`: something a lesson should have said.',
    ),
  title: z
    .string()
    .min(1)
    .max(300)
    .describe('A QnA: the question, clear and general. A note: a short title.'),
  text: z
    .string()
    .min(1)
    .max(4000)
    .describe(
      'A QnA: the answer, in Markdown, short. A note: what to know or to add, in a few sentences.',
    ),
  refs: z.array(z.string()).describe('The map entities, outcomes or lessons it is about, by id.'),
  anchors: z
    .array(z.string())
    .default([])
    .describe('A QnA: the symbol anchors its answer rests on, `entity#symbol`.'),
  check: z
    .object({
      state: z
        .enum(['checked', 'unconfirmed'])
        .describe(
          '`checked`: the code says what the answer says; `unconfirmed`: it does not, or not clearly.',
        ),
      note: z.string().default('').describe('What could not be confirmed, or what was fixed.'),
      files: z.array(cited).default([]).describe('The files read to check it.'),
    })
    .optional()
    .describe('A QnA: its check against the code.'),
  merge: z
    .string()
    .optional()
    .describe('A QnA that duplicates an existing one: its id. The text is then the merged answer.'),
});
export type CandidateInput = z.infer<typeof candidateInput>;

export const extraction = z.object({
  source: z.string().describe('The source id the prompt gave.'),
  candidates: z.array(candidateInput).max(10),
});
export type Extraction = z.infer<typeof extraction>;

/** What a conversation is, for harvest: its id, where it came from, how far it went. */
export interface Conversation {
  source: string;
  lesson: string;
  label: string;
  turns: number;
  /** Whether it can be extracted now: the agent is not mid-turn. */
  settled: boolean;
  last: string;
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'note';

/**
 * The learner's harvest, in `drillme/.learner/harvest/`, one file per
 * conversation. Read from disk every time, so that the server and the
 * command line share it.
 */
export class Harvest {
  readonly folder: string;
  readonly #conversations: string;
  #writing: Promise<void> = Promise.resolve();

  constructor(courseFolder: string) {
    this.folder = join(courseFolder, '.learner', 'harvest');
    this.#conversations = join(courseFolder, '.learner', 'conversations');
  }

  #file(source: string): string {
    return join(this.folder, `${slug(source.replace(':', '-'))}.json`);
  }

  async #write(file: string, value: unknown): Promise<void> {
    const write = async () => {
      await mkdir(dirname(file), { recursive: true });
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
      await rename(temporary, file);
    };
    this.#writing = this.#writing.then(write, write);
    return this.#writing;
  }

  async source(source: string): Promise<HarvestSource | undefined> {
    try {
      return JSON.parse(await readFile(this.#file(source), 'utf8')) as HarvestSource;
    } catch {
      return undefined;
    }
  }

  save(entry: HarvestSource): Promise<void> {
    const stored = {
      ...entry,
      candidates: entry.candidates.map(({ html: _html, ...candidate }) => candidate),
    };
    return this.#write(this.#file(entry.source), stored);
  }

  /** Every conversation kept on this machine. */
  async conversations(course: Course): Promise<Conversation[]> {
    let files: string[] = [];
    try {
      files = await readdir(this.#conversations);
    } catch {
      return [];
    }
    const found: Conversation[] = [];
    for (const file of files.filter((f) => f.endsWith('.json')).sort()) {
      let value: AskThread | DialogueView;
      try {
        value = JSON.parse(await readFile(join(this.#conversations, file), 'utf8'));
      } catch {
        continue;
      }
      const last = value.turns.at(-1)?.at ?? '';
      if (file.startsWith('dialogue-')) {
        const dialogue = value as DialogueView;
        found.push({
          source: `dialogue:${dialogue.id}`,
          lesson: dialogue.lesson,
          label: `Dialogue: ${course.outcomes.get(dialogue.id)?.title ?? dialogue.id}`,
          turns: dialogue.turns.length,
          settled: dialogue.state !== 'thinking',
          last,
        });
      } else {
        const thread = value as AskThread;
        found.push({
          source: `thread:${thread.id}`,
          lesson: thread.lesson,
          label: course.lessons.get(thread.lesson)?.title ?? thread.lesson,
          turns: thread.turns.length,
          settled: thread.state !== 'thinking',
          last,
        });
      }
    }
    return found;
  }

  /** The conversations with turns not yet extracted, settled, with an agent turn. */
  async stale(course: Course): Promise<Conversation[]> {
    const stale: Conversation[] = [];
    for (const conversation of await this.conversations(course)) {
      if (!conversation.settled || conversation.turns < 2) continue;
      const kept = await this.source(conversation.source);
      if (kept === undefined || kept.upTo < conversation.turns) stale.push(conversation);
    }
    return stale;
  }

  /** Marks a conversation as being extracted, for the page. */
  async extracting(conversation: Conversation): Promise<void> {
    const kept = await this.source(conversation.source);
    await this.save({
      source: conversation.source,
      lesson: conversation.lesson,
      label: conversation.label,
      upTo: kept?.upTo ?? 0,
      state: 'extracting',
      candidates: kept?.candidates ?? [],
    });
  }

  async failed(source: string, failure: string): Promise<void> {
    const kept = await this.source(source);
    if (kept === undefined) return;
    kept.state = 'failed';
    kept.failure = failure;
    await this.save(kept);
  }

  /**
   * Keeps an extraction: the new candidates replace the old, but a candidate
   * the learner edited, one already sent, and one dismissed, stays. A new
   * candidate with the title of a dismissed one is not brought back.
   */
  async put(course: Course, input: Extraction): Promise<HarvestSource> {
    const conversation = (await this.conversations(course)).find((c) => c.source === input.source);
    if (conversation === undefined) throw new Error(`No conversation ${input.source}.`);
    const kept = await this.source(input.source);
    const stay = (kept?.candidates ?? []).filter(
      (c) => c.edited || c.sentTo !== undefined || c.dismissed === true,
    );
    const used = new Set(stay.map((c) => c.id));
    const dismissedTitles = new Set(
      stay.filter((c) => c.dismissed === true).map((c) => slug(c.title)),
    );
    const fresh: HarvestCandidate[] = [];
    for (const candidate of input.candidates) {
      if (dismissedTitles.has(slug(candidate.title))) continue;
      let id = slug(candidate.title);
      for (let n = 2; used.has(id); n++) id = `${slug(candidate.title)}-${n}`;
      used.add(id);
      const kept: HarvestCandidate = {
        id,
        kind: candidate.kind,
        title: candidate.title,
        text: candidate.text,
        refs: candidate.refs,
        anchors: candidate.kind === 'qna' ? candidate.anchors : [],
        include:
          candidate.kind === 'gap' ||
          (candidate.kind === 'qna' && candidate.check?.state === 'checked'),
        edited: false,
      };
      if (candidate.kind === 'qna' && candidate.check !== undefined) {
        kept.check = {
          state: candidate.check.state,
          note: candidate.check.note,
          files: candidate.check.files.map((f) => ({
            path: f.path,
            ...(f.repo === undefined ? {} : { repo: f.repo }),
            ...(f.line === undefined ? {} : { line: f.line }),
          })),
        };
      }
      if (candidate.kind === 'qna' && candidate.merge !== undefined) kept.merge = candidate.merge;
      fresh.push(kept);
    }
    const entry: HarvestSource = {
      source: input.source,
      lesson: conversation.lesson,
      label: conversation.label,
      upTo: conversation.turns,
      extractedAt: new Date().toISOString(),
      state: 'done',
      candidates: [...stay, ...fresh],
    };
    await this.save(entry);
    return entry;
  }

  /**
   * The learner's change to a candidate: its text, whether it is sent, or
   * that it is put away (`dismissed`, which also leaves it out) or brought
   * back. A candidate already sent cannot be dismissed.
   */
  async edit(
    source: string,
    id: string,
    change: { include?: boolean; title?: string; text?: string; dismissed?: boolean },
  ): Promise<HarvestSource> {
    const kept = await this.source(source);
    const candidate = kept?.candidates.find((c) => c.id === id);
    if (kept === undefined || candidate === undefined)
      throw new Error(`No candidate ${source} ${id}.`);
    if (change.dismissed !== undefined && candidate.sentTo === undefined) {
      if (change.dismissed) {
        candidate.dismissed = true;
        candidate.include = false;
      } else {
        delete candidate.dismissed;
      }
    }
    if (change.include !== undefined && candidate.dismissed !== true) {
      candidate.include = change.include;
    }
    if (change.title !== undefined && change.title.trim() !== '') {
      candidate.title = change.title.trim();
      candidate.edited = true;
    }
    if (change.text !== undefined && change.text.trim() !== '') {
      candidate.text = change.text.trim();
      candidate.edited = true;
    }
    await this.save(kept);
    return kept;
  }

  /**
   * Puts away every candidate the learner left out (and has not sent), of one
   * lesson or of all.
   *
   * @returns How many were dismissed.
   */
  async dismissLeftOut(course: Course, lesson?: string): Promise<number> {
    let count = 0;
    for (const conversation of await this.conversations(course)) {
      if (lesson !== undefined && conversation.lesson !== lesson) continue;
      const kept = await this.source(conversation.source);
      if (kept === undefined) continue;
      let changed = false;
      for (const candidate of kept.candidates) {
        if (candidate.include || candidate.sentTo !== undefined || candidate.dismissed === true) {
          continue;
        }
        candidate.dismissed = true;
        count += 1;
        changed = true;
      }
      if (changed) await this.save(kept);
    }
    return count;
  }

  async view(course: Course): Promise<HarvestView> {
    const sources: HarvestSource[] = [];
    for (const conversation of await this.conversations(course)) {
      const kept = await this.source(conversation.source);
      if (kept === undefined) continue;
      for (const candidate of kept.candidates) candidate.html = renderMarkdown(candidate.text);
      sources.push(kept);
    }
    sources.sort((a, b) => (b.extractedAt ?? '').localeCompare(a.extractedAt ?? ''));
    const extracting = new Set(
      sources.filter((s) => s.state === 'extracting').map((s) => s.source),
    );
    const stale = (await this.stale(course)).filter((c) => !extracting.has(c.source));
    return { sources, stale: stale.length };
  }

  /**
   * Writes the chosen candidates into the course: a QnA into `qna/` (merged
   * into the one it duplicates), a misconception or a gap into `inbox/`.
   * Returns the files written and a commit message to suggest.
   */
  async send(course: Course): Promise<{ written: string[]; message: string }> {
    const written: string[] = [];
    const counts = { qna: 0, misconception: 0, gap: 0 };
    for (const conversation of await this.conversations(course)) {
      const kept = await this.source(conversation.source);
      if (kept === undefined) continue;
      let changed = false;
      for (const candidate of kept.candidates) {
        if (!candidate.include || candidate.sentTo !== undefined || candidate.dismissed === true) {
          continue;
        }
        const file = await this.#writeCandidate(course, candidate);
        candidate.sentTo = file;
        written.push(file);
        counts[candidate.kind] += 1;
        changed = true;
      }
      if (changed) await this.save(kept);
    }
    const parts = [
      counts.qna > 0 ? `${counts.qna} QnA` : '',
      counts.misconception > 0
        ? `${counts.misconception} misconception${counts.misconception > 1 ? 's' : ''}`
        : '',
      counts.gap > 0 ? `${counts.gap} lesson gap${counts.gap > 1 ? 's' : ''}` : '',
    ].filter((p) => p !== '');
    return { written, message: `drillme: ${parts.join(', ')} from a learner's questions` };
  }

  async #writeCandidate(course: Course, candidate: HarvestCandidate): Promise<string> {
    const refs = [
      ...new Set([...candidate.refs, ...candidate.anchors.map((a) => a.split('#')[0] ?? a)]),
    ].filter((r) => r !== '');
    if (candidate.kind === 'qna') {
      const existing =
        candidate.merge === undefined
          ? undefined
          : course.qna.find((q) => q.id === candidate.merge);
      const id = existing?.id ?? (await this.#freeId(course, 'qna', candidate.title));
      const file = join('qna', `${id.slice(4)}.md`);
      const front: Record<string, unknown> = {
        id,
        question: existing?.question ?? candidate.title,
        refs: [...new Set([...(existing?.refs ?? []), ...refs])],
      };
      if (candidate.anchors.length > 0) front.anchors = candidate.anchors;
      await this.#writeMarkdown(course, file, front, candidate.text);
      return `drillme/${file}`;
    }
    const id = await this.#freeId(course, 'inbox', candidate.title);
    const file = join('inbox', `${id.slice(6)}.md`);
    await this.#writeMarkdown(
      course,
      file,
      { id, kind: candidate.kind, refs, from: 'harvest' },
      `# ${candidate.title}\n\n${candidate.text}`,
    );
    return `drillme/${file}`;
  }

  async #freeId(course: Course, kind: 'qna' | 'inbox', title: string): Promise<string> {
    const base = slug(title);
    for (let n = 1; ; n++) {
      const name = n === 1 ? base : `${base}-${n}`;
      try {
        await readFile(join(course.folder, kind, `${name}.md`));
      } catch {
        return `${kind}.${name}`;
      }
    }
  }

  async #writeMarkdown(
    course: Course,
    file: string,
    front: Record<string, unknown>,
    body: string,
  ): Promise<void> {
    const full = join(course.folder, file);
    await mkdir(dirname(full), { recursive: true });
    // JSON values are YAML too: strings quoted safely, lists on one line.
    const yaml = Object.entries(front)
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
      .join('\n');
    await writeFile(full, `---\n${yaml}\n---\n\n${body.trim()}\n`);
  }
}

const quote = (text: string) => `"""\n${text.replaceAll('"""', '" " "')}\n"""`;

/** What the extraction is told: the rules, and the conversation with its course around it. */
export async function extractionMaterial(
  course: Course,
  source: string,
  folder: string,
): Promise<string> {
  const [kind, id] = [source.slice(0, source.indexOf(':')), source.slice(source.indexOf(':') + 1)];
  const file =
    kind === 'dialogue'
      ? join(folder, '.learner', 'conversations', `dialogue-${slug(id)}.json`)
      : join(folder, '.learner', 'conversations', `${id}.json`);
  const value = JSON.parse(await readFile(file, 'utf8')) as AskThread | DialogueView;
  const lesson = course.lessons.get(value.lesson);
  const repos = course.state.repos.map((repo) => `- ${repo.name}: ${repo.path}`).join('\n');
  const existing = course.qna.map((q) => `- ${q.id}: ${q.question}`).join('\n');
  const transcript = value.turns
    .map((turn) => {
      const who = turn.role === 'agent' ? 'Agent' : 'Learner';
      const reply = 'reply' in turn ? turn.reply : undefined;
      const words =
        reply === 'hint'
          ? `(asks for a hint) ${turn.text}`
          : reply === 'end'
            ? '(ends here)'
            : turn.text;
      return `${who}: ${words}`;
    })
    .join('\n\n');
  const lines = [
    `Source: ${source}`,
    '',
    'Repositories (name: folder, from here):',
    repos,
    '',
    `Lesson: ${lesson?.title ?? value.lesson} (${value.lesson}, drillme/${lesson?.file ?? ''})`,
  ];
  if (kind === 'dialogue') {
    const outcome = course.outcomes.get(id);
    lines.push(
      `A dialogue on the outcome: ${outcome?.title ?? id} (${id})`,
      'Its understanding target:',
      quote(outcome?.evidence ?? ''),
    );
    const notTaught = (value as DialogueView).wrapUp?.notTaught ?? [];
    if (notTaught.length > 0) {
      lines.push(
        '',
        "Points of the target the lessons read did not teach (the dialogue's wrap-up): each is a gap, unless a later lesson of the outcome teaches it:",
        ...notTaught.map((point) => `- ${point}`),
      );
    }
  } else {
    const thread = value as AskThread;
    lines.push(
      thread.kind === 'find'
        ? 'A find-in-code task: the learner gave places, the agent judged them.'
        : 'Questions the learner asked about the lesson.',
    );
  }
  lines.push(
    '',
    'The QnA the course already has (id: question):',
    existing === '' ? '(none)' : existing,
    '',
    'The conversation:',
    quote(transcript),
  );
  return lines.join('\n');
}

/** The rules of extraction, the same for the server's run and the terminal's. */
export const EXTRACT_RULES = `Harvest a drillme learner's conversation for the course: read it, and give
at most a few candidates, each rewritten. Read only; change nothing.

What to take:
- **qna**: a question others would ask too, with its answer. Not a question
  only this learner needs (a typo, a setup problem of their machine), not
  one the lesson already answers plainly. Check the answer against the code
  now: read the files it rests on; fix what the code contradicts; give its
  claims as symbol anchors (\`entity#symbol\`, the map's entity ids from
  drillme/map/); \`check\`: \`checked\` with the files read, or
  \`unconfirmed\` with what the code does not confirm. When an existing QnA
  asks the same, give \`merge\` with its id and a merged answer.
- **misconception**: a mix-up the learner showed (most often in a
  dialogue), stated as a common mix-up and what is true: "A common mix-up:
  …". Only one the conversation showed, not one you imagine.
- **gap**: something a lesson should have said, shown by a question the
  lesson should have answered or a part the learner found hard. Name the
  lesson in \`refs\`.

How to write each:
- A QnA's answer: what the code does, in at most five sentences (about a
  hundred words), with the files or symbols named; no step-by-step
  tutorial. A note: two or three sentences.
- Short and clear, about the topic, never about the person: no "you
  thought", no names, nothing of the learner's machine, no quote of their
  words. Free of their typos and tangles.
- \`refs\`: the map entities, outcomes or lessons it is about.
- Nothing worth taking: give no candidates. Most conversations give one
  or none.`;
