import { useEffect, useState } from 'preact/hooks';
import type { AskThread, Citation, DialogueBlock, FindBlock } from '../../../src/shared/types';
import { ApiError, api } from '../api';
import { dialoguePath } from '../router';
import { agentAvailability, useApp } from '../state';
import { html, StopCode } from './blocks';

/** The files a turn rests on, short. */
export function readLine(read: Citation[] | undefined): string {
  const files = (read ?? []).map(
    (c) => `${c.repo ? `${c.repo}/` : ''}${c.path}${c.line ? `:${c.line}` : ''}`,
  );
  if (files.length === 0) return '';
  return ` · read ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}`;
}

let files: Promise<string[]> | undefined;

/** The repositories' files, read once per page, for completion. */
function useFiles(): string[] {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    files ??= api.files().catch(() => []);
    let live = true;
    void files.then((found) => {
      if (live) setList(found);
    });
    return () => {
      live = false;
    };
  }, []);
  return list;
}

/** The paths that complete what was typed: those that start with it first, then those that hold it. */
function completions(all: string[], typed: string): string[] {
  const path = typed.trim().split(/[:#\s]/)[0] ?? '';
  if (path.length < 2) return [];
  const lower = path.toLowerCase();
  const starts = all.filter((file) => file.toLowerCase().startsWith(lower));
  const holds = all.filter(
    (file) => !file.toLowerCase().startsWith(lower) && file.toLowerCase().includes(lower),
  );
  return [...starts, ...holds].slice(0, 12);
}

const VERDICT = {
  right: 'Found it.',
  close: 'Close.',
  wrong: 'Not there.',
} as const;

/** "Find where X happens": the learner searches with their own tools and gives the place. */
export function FindInCode({ lesson, block }: { lesson: string; block: FindBlock }) {
  const app = useApp();
  const available = agentAvailability(app);
  const all = useFiles();
  const thread: AskThread | undefined = [...app.threads.values()]
    .filter((t) => t.lesson === lesson && t.block === block.id)
    .at(-1);
  const reading = thread === undefined ? undefined : app.reading.get(thread.id);
  const found = thread?.turns.some((turn) => turn.verdict === 'right') ?? false;
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState(false);
  const options = completions(all, text);
  const listId = `${block.id}-files`;

  const send = async () => {
    const place = text.trim();
    if (place === '' || sending) return;
    setSending(true);
    setError(undefined);
    setText('');
    try {
      const input: Parameters<typeof api.ask>[0] = { lesson, block: block.id, question: place };
      if (thread !== undefined) input.thread = thread.id;
      app.putThread(await api.ask(input));
    } catch (failure) {
      setText(place);
      setError(
        failure instanceof ApiError && failure.code === 'busy'
          ? 'The agent is still looking at your last answer.'
          : 'Your answer could not be sent. Try again.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <section class="card check find" id={block.id} aria-label="Find in the code">
      <div class="check-kicker">Find in the code</div>
      <h2 class="check-title" {...html(block.titleHtml)} />
      {block.problem !== undefined && <div class="problem">{block.problem}</div>}
      <p class="muted find-how">
        Search with your editor or <code>grep</code>, then give the place: a path,{' '}
        <code>path:line</code>, <code>path#symbol</code>, or a line of code pasted.
      </p>
      {thread?.turns.map((turn) =>
        turn.role === 'learner' ? (
          <div class="turn-learner" key={turn.at}>
            {turn.text}
          </div>
        ) : (
          <div class={`turn-agent verdict-${turn.verdict ?? 'none'}`} key={turn.at}>
            <div class="turn-meta">
              {turn.verdict === undefined ? 'Agent' : VERDICT[turn.verdict]}
              {readLine(turn.read)}
            </div>
            <div class="prose" {...html(turn.html ?? '')} />
          </div>
        ),
      )}
      {thread?.state === 'thinking' && (
        <div class="turn-agent muted" role="status">
          <span class="dot pulse" style={{ display: 'inline-block', marginRight: '8px' }} />
          {reading === undefined ? 'The agent is looking at that place…' : `Reading ${reading}`}
        </div>
      )}
      {thread?.state === 'failed' && available.ok && (
        <div class="notice" role="alert">
          {thread.failure ?? 'The agent could not look.'} Try again when it is ready.
        </div>
      )}
      {error !== undefined && (
        <div class="notice" role="alert">
          {error}
        </div>
      )}
      {!found &&
        (available.ok ? (
          <form
            class="find-form"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <input
              type="text"
              class="find-input"
              aria-label="The place you found"
              placeholder="src/… , src/…:42 , src/…#name , or a line of code"
              list={listId}
              value={text}
              maxLength={4000}
              spellcheck={false}
              autoComplete="off"
              onInput={(event) => setText(event.currentTarget.value)}
            />
            <datalist id={listId}>
              {options.map((path) => (
                <option key={path} value={path} />
              ))}
            </datalist>
            <button
              type="submit"
              class="btn btn-primary"
              disabled={sending || text.trim() === '' || thread?.state === 'thinking'}
            >
              Check
            </button>
          </form>
        ) : (
          <div class="notice">
            <span class="muted">{available.reason}</span> You can still look, then see the place
            below.
          </div>
        ))}
      <div class="check-actions">
        {block.answer !== undefined && (
          <button type="button" class="btn" aria-expanded={shown} onClick={() => setShown(!shown)}>
            {shown ? 'Hide the place' : found ? 'Show it in the code' : 'Show me'}
          </button>
        )}
      </div>
      {shown && block.answer !== undefined && (
        <div class="reveal">
          <StopCode stop={block.answer} />
          {block.revealHtml !== '' && <div class="prose" {...html(block.revealHtml)} />}
        </div>
      )}
    </section>
  );
}

/** The way into an outcome's dialogue, from a lesson: where it stands, and one button. */
export function DialogueCard({ lesson, block }: { lesson: string; block: DialogueBlock }) {
  const app = useApp();
  const kept = app.dialogues.get(block.outcome);
  useEffect(() => {
    api.dialogue(block.outcome).then(
      (found) => {
        if (found !== null) app.putDialogue(found);
      },
      () => undefined,
    );
  }, [block.outcome]);
  const path = dialoguePath(block.outcome, lesson);
  const label =
    kept === undefined || kept.turns.length === 0
      ? 'Start the conversation'
      : kept.state === 'ended'
        ? 'Read it again'
        : 'Go on where you stopped';
  return (
    <section class="card check talk" id={block.id} aria-label={block.title}>
      <div class="check-kicker">Talk it through</div>
      <h2 class="check-title">{block.title}</h2>
      {block.problem !== undefined && <div class="problem">{block.problem}</div>}
      <div class="muted talk-about">About: {block.outcomeTitle}</div>
      {block.introHtml !== '' && <div class="prose" {...html(block.introHtml)} />}
      <p class="muted talk-how">
        A conversation with the agent, from the real code: ask what is not clear, say it in your own
        words, go deeper where you want. Not graded. It opens in a new tab, so the lesson stays at
        hand.
      </p>
      <a class="btn btn-primary" href={path} target="_blank" rel="noopener">
        {label}
      </a>
      {kept !== undefined && kept.threads.length > 0 && (
        <span class="muted talk-so-far">
          {' '}
          {kept.threads.filter((t) => t.state === 'clear').length} of {kept.threads.length} threads
          clear
        </span>
      )}
    </section>
  );
}
