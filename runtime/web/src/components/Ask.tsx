import { useEffect, useRef, useState } from 'preact/hooks';
import type { AskThread, ProseBlock, QnaView } from '../../../src/shared/types';

/** What Ask needs of a block: its id, and the map entities it names. */
export interface Askable {
  id: string;
  refs: string[];
}

import { ApiError, api } from '../api';
import { Bubble } from '../icons';
import { agentAvailability, useApp } from '../state';

const html = (value: string) => ({ dangerouslySetInnerHTML: { __html: value } });

/** A model's label, as the agent's list gives it; none: the agent's default. */
export function modelLabel(models: { id: string; label: string }[] | undefined, id?: string) {
  if (id === undefined) return 'Default model';
  return models?.find((m) => m.id === id)?.label ?? id;
}

function citations(thread: AskThread, index: number, model: string): string {
  const turn = thread.turns[index];
  const read = turn?.read ?? [];
  if (read.length === 0) return `Agent · ${model}`;
  const files = read.map(
    (c) => `${c.repo ? `${c.repo}/` : ''}${c.path}${c.line ? `:${c.line}` : ''}`,
  );
  return `Agent · ${model} · read ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}`;
}

function Thread({ thread, quiet }: { thread: AskThread; quiet: boolean }) {
  const app = useApp();
  const reading = app.reading.get(thread.id);
  const model = modelLabel(app.status?.models, thread.model);
  return (
    <>
      {thread.turns.map((turn, index) =>
        turn.role === 'learner' ? (
          <div class="turn-learner" key={turn.at}>
            {turn.text}
          </div>
        ) : (
          <div class="turn-agent" key={turn.at}>
            <div class="turn-meta">{citations(thread, index, model)}</div>
            <div class="prose" {...html(turn.html ?? '')} />
          </div>
        ),
      )}
      {thread.state === 'thinking' && (
        <div class="turn-agent muted" role="status">
          <span class="dot pulse" style={{ display: 'inline-block', marginRight: '8px' }} />
          {reading === undefined ? 'The agent is reading the code…' : `Reading ${reading}`}
        </div>
      )}
      {thread.state === 'failed' && !quiet && (
        <div class="notice" role="alert">
          {thread.failure ?? 'The agent could not answer.'} Ask again when it is ready.
        </div>
      )}
    </>
  );
}

function AskForm({
  placeholder,
  disabled,
  focus,
  initial = '',
  onAsk,
}: {
  placeholder: string;
  disabled: boolean;
  /** Text to start from: the learner's answer, for "Ask about my answer". */
  initial?: string;
  /** Only when the learner opened the panel: a panel opened on load never moves the page. */
  focus: boolean;
  onAsk: (question: string) => Promise<void>;
}) {
  const [text, setText] = useState(initial);
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  // On mount only.
  useEffect(() => {
    const area = ref.current;
    if (area !== null && initial !== '') {
      area.style.height = `${area.scrollHeight}px`;
      area.setSelectionRange(initial.length, initial.length);
    }
    if (focus) area?.focus();
  }, []);
  const send = async () => {
    const question = text.trim();
    if (question === '' || sending) return;
    setSending(true);
    try {
      await onAsk(question);
      setText('');
    } finally {
      setSending(false);
    }
  };
  return (
    <form
      class="ask-form"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <textarea
        ref={ref}
        rows={1}
        aria-label={placeholder}
        placeholder={placeholder}
        value={text}
        maxLength={4000}
        onInput={(event) => {
          const area = event.currentTarget;
          setText(area.value);
          area.style.height = 'auto';
          area.style.height = `${area.scrollHeight}px`;
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            void send();
          }
        }}
      />
      <button
        type="submit"
        class="btn btn-primary"
        style={{ minHeight: '34px' }}
        disabled={disabled || sending || text.trim() === ''}
      >
        Ask
      </button>
    </form>
  );
}

/** The inline Ask under a block: reviewed QnA nearby first, then the agent. */
export function AskPanel({
  lesson,
  block,
  nearby,
  focus,
  initial = '',
  label = 'Ask about this paragraph',
  lines,
}: {
  lesson: string;
  block: Askable;
  nearby: QnaView[];
  focus: boolean;
  initial?: string;
  label?: string;
  /** Lines of a code tour's stop, and how they read (`src/a.ts:3–7`): the threads on them. */
  lines?: { stop: number; from: number; to: number; about: string };
}) {
  const app = useApp();
  const available = agentAvailability(app);
  const threads = [...app.threads.values()].filter(
    (t) =>
      t.lesson === lesson &&
      t.block === block.id &&
      t.about === lines?.about &&
      t.earlier === undefined,
  );
  const last = threads.at(-1);
  const [error, setError] = useState<string | undefined>(undefined);

  const ask = async (question: string) => {
    setError(undefined);
    try {
      const input: Parameters<typeof api.ask>[0] = { lesson, block: block.id, question };
      if (last !== undefined) input.thread = last.id;
      else if (lines !== undefined) {
        input.lines = { stop: lines.stop, from: lines.from, to: lines.to };
      }
      app.putThread(await api.ask(input));
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === 'busy'
          ? 'The agent is still answering the last question.'
          : 'The question could not be sent. Try again.',
      );
      throw failure;
    }
  };

  return (
    <section class="ask-panel" aria-label={label}>
      {nearby.length > 0 && (
        <>
          <div class="ask-panel-label">Already answered nearby</div>
          {nearby.map((qna) => (
            <details class="qna-near" key={qna.id}>
              <summary>{qna.question}</summary>
              <div class="answer prose" {...html(qna.answerHtml)} />
            </details>
          ))}
        </>
      )}
      <div class="turns">
        {threads.map((thread) => (
          // While the agent cannot answer, the notice below says why, once.
          <Thread key={thread.id} thread={thread} quiet={!available.ok} />
        ))}
        {available.ok ? (
          <>
            {error !== undefined && (
              <div class="notice" role="alert">
                {error}
              </div>
            )}
            <AskForm
              placeholder={last === undefined ? `${label}…` : 'Ask a follow-up…'}
              disabled={last?.state === 'thinking'}
              focus={focus}
              initial={last === undefined ? initial : ''}
              onAsk={ask}
            />
          </>
        ) : (
          <div class="notice">
            <div style={{ fontWeight: 600, marginBottom: '2px' }}>
              {app.online ? 'The agent cannot answer now' : 'The agent is offline'}
            </div>
            <div class="muted">
              {available.reason}{' '}
              {nearby.length > 0 ? 'The reviewed answers above still apply. ' : ''}
              {app.online ? '' : 'To ask your own, start the server:'}
            </div>
            {!app.online && (
              <code style={{ display: 'inline-block', marginTop: '8px' }}>npx drillme serve</code>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** Reviewed QnA sharing a map entity with the block; else the lesson's. */
export function nearbyQna(qna: QnaView[], block: Askable): QnaView[] {
  const near = qna.filter((q) => q.refs.some((ref) => block.refs.includes(ref)));
  return (near.length > 0 ? near : qna).slice(0, 3);
}

/** The questions asked on a block (lines of a code tour aside): the page marks where they are. */
/** The questions asked on a block: every learner turn of its threads, follow-ups included. */
export function useAsked(lesson: string, block: string): number {
  const app = useApp();
  return [...app.threads.values()]
    .filter(
      (t) =>
        t.lesson === lesson &&
        t.block === block &&
        t.about === undefined &&
        t.earlier === undefined &&
        t.kind !== 'find',
    )
    .reduce((sum, t) => sum + t.turns.filter((turn) => turn.role === 'learner').length, 0);
}

/** A small count on an Ask button: questions were asked here. */
export function AskedCount({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span class="asked-count" aria-hidden="true">
      {count}
    </span>
  );
}

const askedLabel = (count: number) =>
  count === 0 ? '' : ` (${count} question${count > 1 ? 's' : ''} asked here)`;

/**
 * Threads asked on text the lesson no longer holds (rewritten since): shown
 * apart, at the end, closed, with the text they were asked on.
 */
export function EarlierThreads({ lesson }: { lesson: string }) {
  const app = useApp();
  const threads = [...app.threads.values()].filter(
    (t) => t.lesson === lesson && t.earlier !== undefined,
  );
  if (threads.length === 0) return null;
  return (
    <details class="earlier-threads">
      <summary>
        {threads.length} question{threads.length > 1 ? 's' : ''} asked on an earlier version of this
        lesson
      </summary>
      {threads.map((thread) => (
        <div class="earlier-thread" key={thread.id}>
          <blockquote class="muted">
            {(thread.earlier ?? '').length > 240
              ? `${(thread.earlier ?? '').slice(0, 240)}…`
              : thread.earlier}
          </blockquote>
          <div class="turns">
            <Thread thread={thread} quiet />
          </div>
        </div>
      ))}
    </details>
  );
}

/** A paragraph (or list, quote, table) with its Ask button in the right margin. */
export function Prose({
  lesson,
  block,
  qna,
}: {
  lesson: string;
  block: ProseBlock;
  qna: QnaView[];
}) {
  const app = useApp();
  const asked = useAsked(lesson, block.id);
  // Closed until the learner opens it; the button shows how many questions were asked here.
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const available = agentAvailability(app).ok;
  const nearby = nearbyQna(qna, block);
  return (
    <>
      <div class="block" id={block.id}>
        <div class="prose" {...html(block.html)} />
        <button
          type="button"
          class={`icon-btn ask-btn${available ? '' : ' unavailable'}${asked > 0 ? ' has-asked' : ''}`}
          aria-label={`Ask about this paragraph${askedLabel(asked)}`}
          aria-expanded={open}
          title={`${available ? 'Ask about this paragraph' : 'The agent cannot answer now'}${askedLabel(asked)}`}
          onClick={() => {
            setOpened(true);
            setOpen(!open);
          }}
        >
          <Bubble />
          <AskedCount count={asked} />
        </button>
      </div>
      {open && <AskPanel lesson={lesson} block={block} nearby={nearby} focus={opened} />}
    </>
  );
}
