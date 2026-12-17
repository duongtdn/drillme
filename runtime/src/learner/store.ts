import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AskThread, DialogueView, LessonProgress, ProgressView } from '../shared/types.js';

/** The learner's settings: the model chosen, by agent id. */
interface Settings {
  models?: Record<string, string>;
}

/**
 * The learner's own files, in `drillme/.learner/`: never shared, kept on
 * this machine. Writes go through a temporary file, so a stop mid-write
 * never leaves a broken file.
 */
export class LearnerStore {
  readonly folder: string;
  #progress: ProgressView | undefined;
  #writing: Promise<void> = Promise.resolve();

  constructor(courseFolder: string) {
    this.folder = join(courseFolder, '.learner');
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

  async #read<T>(file: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as T;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || error instanceof SyntaxError) return undefined;
      throw error;
    }
  }

  async progress(): Promise<ProgressView> {
    this.#progress ??= (await this.#read<ProgressView>(join(this.folder, 'progress.json'))) ?? {
      lessons: {},
    };
    return this.#progress;
  }

  async chooseTrack(track: string): Promise<ProgressView> {
    const progress = await this.progress();
    progress.track = track;
    await this.#write(join(this.folder, 'progress.json'), progress);
    return progress;
  }

  /** Records that a lesson was opened, or read to its end, at its version. */
  async mark(lesson: string, what: 'opened' | 'read', version?: string): Promise<ProgressView> {
    const progress = await this.progress();
    const entry: LessonProgress = progress.lessons[lesson] ?? {};
    const now = new Date().toISOString();
    entry.opened ??= now;
    if (what === 'read') {
      entry.read = now;
      if (version !== undefined) entry.version = version;
    }
    progress.lessons[lesson] = entry;
    progress.current = lesson;
    await this.#write(join(this.folder, 'progress.json'), progress);
    return progress;
  }

  /** The model chosen for an agent (its id), kept in `settings.json`; none: the agent's default. */
  async model(agent: string): Promise<string | undefined> {
    const settings = await this.#read<Settings>(join(this.folder, 'settings.json'));
    const model = settings?.models?.[agent];
    return typeof model === 'string' ? model : undefined;
  }

  async chooseModel(agent: string, model: string | undefined): Promise<void> {
    const file = join(this.folder, 'settings.json');
    const settings = (await this.#read<Settings>(file)) ?? {};
    const models = { ...(settings.models ?? {}) };
    if (model === undefined) delete models[agent];
    else models[agent] = model;
    await this.#write(file, { ...settings, models });
  }

  #threadFile(id: string): string {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Not a thread id: ${id}`);
    return join(this.folder, 'conversations', `${id}.json`);
  }

  thread(id: string): Promise<AskThread | undefined> {
    return this.#read<AskThread>(this.#threadFile(id));
  }

  saveThread(thread: AskThread): Promise<void> {
    return this.#write(this.#threadFile(thread.id), thread);
  }

  #dialogueFile(outcome: string): string {
    return this.#threadFile(`dialogue-${outcome.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  }

  dialogue(outcome: string): Promise<DialogueView | undefined> {
    return this.#read<DialogueView>(this.#dialogueFile(outcome));
  }

  saveDialogue(dialogue: DialogueView): Promise<void> {
    return this.#write(this.#dialogueFile(dialogue.id), dialogue);
  }
}
