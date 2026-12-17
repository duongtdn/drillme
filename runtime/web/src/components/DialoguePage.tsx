import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { DialogueBlock, DialogueView } from '../../../src/shared/types';
import { ApiError, api } from '../api';
import { lessonPath, onLink } from '../router';
import { agentAvailability, useApp } from '../state';
import { modelLabel } from './Ask';
import { readLine } from './agentForms';
import { html } from './blocks';

/** How far from the bottom still counts as following the newest turn. */
const NEAR_END = 120;

function nearEnd(): boolean {
  return window.innerHeight + window.scrollY >= document.body.scrollHeight - NEAR_END;
}

/** The answer box, kept at the bottom of the window: answer, a hint, or end here. */
function AnswerBox({
  waiting,
  disabled,
  onReply,
}: {
  waiting: boolean;
  disabled: boolean;
  onReply: (reply: 'answer' | 'hint' | 'end', text: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (waiting) ref.current?.focus({ preventScroll: true });
  }, [waiting]);
  const send = async (reply: 'answer' | 'hint' | 'end') => {
    const words = text.trim();
    if (sending || (reply === 'answer' && words === '')) return;
    setSending(true);
    setText('');
    if (ref.current !== null) ref.current.style.height = 'auto';
    try {
      await onReply(reply, reply === 'end' ? '' : words);
    } catch {
      setText(text);
    } finally {
      setSending(false);
    }
  };
  const off = disabled || sending || !waiting;
  return (
    <form
      class="answer-box"
      onSubmit={(event) => {
        event.preventDefault();
        void send('answer');
      }}
    >
      <div class="answer-state muted" role="status">
        {waiting ? (
          <>
            <span class="dot" /> The agent is waiting for you
          </>
        ) : (
          'The agent is thinking…'
        )}
      </div>
      <textarea
        ref={ref}
        rows={2}
        aria-label="Your answer"
        placeholder="Answer, or ask, in your own words…"
        value={text}
        maxLength={4000}
        disabled={disabled}
        onInput={(event) => {
          const area = event.currentTarget;
          setText(area.value);
          area.style.height = 'auto';
          area.style.height = `${Math.min(area.scrollHeight, 240)}px`;
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            void send('answer');
          }
        }}
      />
      <div class="answer-actions">
        <button type="button" class="btn" disabled={off} onClick={() => void send('hint')}>
          I'm not sure — give me a hint
        </button>
        <button type="button" class="btn" disabled={off} onClick={() => void send('end')}>
          End here
        </button>
        <button type="submit" class="btn btn-primary" disabled={off || text.trim() === ''}>
          Send
        </button>
      </div>
    </form>
  );
}

/** An outcome's dialogue: the agent asks, the learner answers, until the point is clear. */
export function DialoguePage({ outcome, from }: { outcome: string; from: string }) {
  const app = useApp();
  const available = agentAvailability(app);
  const dialogue: DialogueView | undefined = app.dialogues.get(outcome);
  const [loaded, setLoaded] = useState(false);
  const [card, setCard] = useState<DialogueBlock | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [starting, setStarting] = useState(false);
  const [unseen, setUnseen] = useState(false);
  const following = useRef(true);
  const lesson = from || dialogue?.lesson || '';

  useEffect(() => {
    api.dialogue(outcome).then(
      (found) => {
        if (found !== null) app.putDialogue(found);
        setLoaded(true);
      },
      () => setLoaded(true),
    );
  }, [outcome]);

  useEffect(() => {
    if (lesson === '') return;
    api.lesson(lesson).then(
      (view) =>
        setCard(
          view.blocks.find(
            (b): b is DialogueBlock => b.kind === 'dialogue' && b.outcome === outcome,
          ),
        ),
      () => undefined,
    );
  }, [lesson, outcome]);

  useEffect(() => {
    const onScroll = () => {
      following.current = nearEnd();
      if (following.current) setUnseen(false);
    };
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);

  // Follow the newest turn, unless the learner scrolled up to reread.
  const count = dialogue?.turns.length ?? 0;
  useLayoutEffect(() => {
    if (count === 0) return;
    if (following.current) window.scrollTo({ top: document.body.scrollHeight });
    else setUnseen(true);
  }, [count, dialogue?.state]);

  const title = card?.outcomeTitle ?? app.course.lessons[lesson]?.title ?? outcome;

  const start = async (fresh: boolean) => {
    setStarting(true);
    setError(undefined);
    try {
      following.current = true;
      app.putDialogue(await api.startDialogue(outcome, lesson, fresh));
    } catch {
      setError('The conversation could not start. Try again.');
    } finally {
      setStarting(false);
    }
  };

  const reply = async (kind: 'answer' | 'hint' | 'end', text: string) => {
    setError(undefined);
    try {
      following.current = true;
      app.putDialogue(await api.replyDialogue(outcome, kind, text));
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === 'busy'
          ? 'The agent is still taking its turn.'
          : 'Your answer could not be sent. Try again.',
      );
      throw failure;
    }
  };

  const reading = app.reading.get(`dialogue:${outcome}`);
  const read = [
    ...new Set(
      (dialogue?.turns ?? []).flatMap((turn) =>
        (turn.read ?? []).map((c) => `${c.repo ? `${c.repo}/` : ''}${c.path}`),
      ),
    ),
  ];
  const started = dialogue !== undefined && dialogue.turns.length > 0;
  const ended = dialogue?.state === 'ended';

  return (
    <div class="layout dialogue-layout">
      <main class="content dialogue-main">
        <div class="dialogue-inner">
          {lesson !== '' && (
            <a class="back-link" href={lessonPath(lesson)} onClick={onLink(lessonPath(lesson))}>
              ← Back to the lesson
            </a>
          )}
          <div class="check-kicker" style={{ marginTop: '16px' }}>
            Talk it through
          </div>
          <h1 class="lesson-title">{title}</h1>
          {!loaded ? (
            <p class="muted">Opening the conversation…</p>
          ) : dialogue === undefined ? (
            <div class="dialogue-intro">
              {card !== undefined && card.introHtml !== '' && (
                <div class="prose" {...html(card.introHtml)} />
              )}
              <p class="muted">
                A conversation about this outcome, from the real code. The agent opens with a
                question; ask it anything the lesson left unclear, or say what you understood in
                your own words. Stuck: ask for a hint. Nothing is graded.
              </p>
              {available.ok ? (
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={starting}
                  onClick={() => void start(false)}
                >
                  {starting ? 'Starting…' : 'Start the conversation'}
                </button>
              ) : (
                <div class="notice">{available.reason}</div>
              )}
            </div>
          ) : (
            <>
              <div class="dialogue-turns">
                {dialogue.turns.map((turn) =>
                  turn.role === 'learner' ? (
                    <div class="turn-learner" key={turn.at}>
                      {turn.reply === 'hint' ? (
                        <span class="muted">
                          I'm not sure — give me a hint.{turn.text === '' ? '' : ` ${turn.text}`}
                        </span>
                      ) : turn.reply === 'end' ? (
                        <span class="muted">End here.</span>
                      ) : (
                        turn.text
                      )}
                    </div>
                  ) : (
                    <div class="turn-agent dialogue-agent" key={turn.at}>
                      <div class="turn-meta">
                        Agent · {modelLabel(app.status?.models, dialogue.model)}
                        {readLine(turn.read)}
                      </div>
                      <div class="prose" {...html(turn.html ?? '')} />
                    </div>
                  ),
                )}
                {dialogue.state === 'thinking' && (
                  <div class="turn-agent muted" role="status">
                    <span
                      class="dot pulse"
                      style={{ display: 'inline-block', marginRight: '8px' }}
                    />
                    {reading === undefined
                      ? 'The agent is reading the code…'
                      : `Reading ${reading}`}
                  </div>
                )}
                {dialogue.state === 'failed' && (
                  <div class="notice" role="alert">
                    {dialogue.failure ?? 'The agent could not go on.'}{' '}
                    {started ? (
                      'Answer again to go on.'
                    ) : (
                      <button
                        type="button"
                        class="btn"
                        disabled={starting || !available.ok}
                        onClick={() => void start(true)}
                      >
                        Try again
                      </button>
                    )}
                  </div>
                )}
              </div>
              {ended && dialogue.wrapUp !== undefined && (
                <section class="wrap-up" aria-label="Wrap-up">
                  <h2>Wrap-up</h2>
                  <div class="prose" {...html(dialogue.wrapUp.html)} />
                  <div class="wrap-cols">
                    <div>
                      <h3>Clear now</h3>
                      <ul>
                        {dialogue.wrapUp.clear.map((point) => (
                          <li key={point}>{point}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3>Worth a second look</h3>
                      <ul>
                        {dialogue.wrapUp.secondLook.map((point) => (
                          <li key={point}>{point}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  {(dialogue.wrapUp.notTaught ?? []).length > 0 && (
                    <div class="wrap-gaps">
                      <h3>Not in the lessons yet</h3>
                      <p class="muted">
                        Part of this outcome the lessons you read do not teach. A harvest
                        (/drillme:harvest) can send it to the course as a gap.
                      </p>
                      <ul>
                        {(dialogue.wrapUp.notTaught ?? []).map((point) => (
                          <li key={point}>{point}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {lesson !== '' && (
                    <a class="btn" href={lessonPath(lesson)} onClick={onLink(lessonPath(lesson))}>
                      Back to the lesson
                    </a>
                  )}
                </section>
              )}
              {error !== undefined && (
                <div class="notice" role="alert">
                  {error}
                </div>
              )}
              {unseen && (
                <button
                  type="button"
                  class="btn new-turn"
                  onClick={() => {
                    following.current = true;
                    setUnseen(false);
                    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
                  }}
                >
                  New turn ↓
                </button>
              )}
              {!ended &&
                (available.ok ? (
                  (started || dialogue.state !== 'failed') && (
                    <AnswerBox
                      waiting={dialogue.state === 'waiting' || dialogue.state === 'failed'}
                      disabled={false}
                      onReply={reply}
                    />
                  )
                ) : (
                  <div class="notice answer-box">{available.reason}</div>
                ))}
            </>
          )}
        </div>
      </main>
      <aside class="dialogue-side" aria-label="About this conversation">
        <h2>Threads so far</h2>
        <div class="muted side-note">Not a score: where the conversation has been.</div>
        {(dialogue?.threads ?? []).length === 0 ? (
          <p class="muted">None yet.</p>
        ) : (
          <ul class="threads">
            {dialogue?.threads.map((thread) => (
              <li key={thread.point} class={`thread-${thread.state}`}>
                <span class="thread-mark" aria-hidden="true">
                  {thread.state === 'clear' ? '✓' : '•'}
                </span>
                {thread.point}
                <span class="sr-only">{thread.state === 'clear' ? ' (clear)' : ' (touched)'}</span>
              </li>
            ))}
          </ul>
        )}
        {read.length > 0 && (
          <>
            <h2>Files the agent looked at</h2>
            <ul class="files">
              {read.map((path) => (
                <li key={path}>
                  <code>{path}</code>
                </li>
              ))}
            </ul>
          </>
        )}
        {dialogue !== undefined && available.ok && (
          <button
            type="button"
            class="btn start-over"
            disabled={starting || dialogue.state === 'thinking'}
            onClick={() => {
              if (dialogue.turns.length === 0 || confirm('Start this conversation over?')) {
                void start(true);
              }
            }}
          >
            Start over
          </button>
        )}
        <p class="muted side-note privacy">
          This conversation stays on this machine, in <code>drillme/.learner/</code>.
        </p>
      </aside>
    </div>
  );
}
