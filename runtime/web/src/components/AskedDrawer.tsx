import { useEffect, useRef, useState } from 'preact/hooks';
import type { HarvestCandidate, HarvestSource, HarvestView } from '../../../src/shared/types';
import { api } from '../api';
import { agentAvailability, currentTrack, lessonsOf, useApp } from '../state';
import { html } from './blocks';

const KIND = {
  qna: 'QnA',
  misconception: 'A common mix-up',
  gap: 'A lesson gap',
} as const;

const ROUTE = {
  qna: 'Goes to drillme/qna/: shown on its lessons, and in search.',
  misconception: "Goes to drillme/inbox/: for the plan's misconceptions to probe.",
  gap: 'Goes to drillme/inbox/: for the next update of the lesson.',
} as const;

function Card({
  source,
  candidate,
  onChange,
}: {
  source: HarvestSource;
  candidate: HarvestCandidate;
  onChange: (view: HarvestView) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(candidate.title);
  const [text, setText] = useState(candidate.text);
  const [busy, setBusy] = useState(false);
  const sent = candidate.sentTo !== undefined;
  const change = async (patch: { include?: boolean; title?: string; text?: string }) => {
    setBusy(true);
    try {
      onChange(await api.editCandidate({ source: source.source, id: candidate.id, ...patch }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <article class={`candidate${candidate.include && !sent ? ' included' : ''}`}>
      <div class="candidate-head">
        <span class="check-kicker">{KIND[candidate.kind]}</span>
        <span class="muted candidate-from">from {source.label}</span>
        {sent ? (
          <span class="chip">Sent</span>
        ) : (
          <label class="candidate-toggle">
            <input
              type="checkbox"
              checked={candidate.include}
              disabled={busy}
              onChange={(event) => void change({ include: event.currentTarget.checked })}
            />
            {candidate.include ? 'Included' : 'Left out'}
          </label>
        )}
      </div>
      {editing ? (
        <form
          class="candidate-edit"
          onSubmit={(event) => {
            event.preventDefault();
            void change({ title, text }).then(() => setEditing(false));
          }}
        >
          <input
            type="text"
            aria-label={candidate.kind === 'qna' ? 'The question' : 'The title'}
            value={title}
            maxLength={300}
            onInput={(event) => setTitle(event.currentTarget.value)}
          />
          <textarea
            aria-label={candidate.kind === 'qna' ? 'The answer' : 'The note'}
            rows={5}
            value={text}
            maxLength={4000}
            onInput={(event) => setText(event.currentTarget.value)}
          />
          <div class="candidate-actions">
            <button type="button" class="btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" class="btn btn-primary" disabled={busy}>
              Save
            </button>
          </div>
        </form>
      ) : (
        <>
          <div class="candidate-title">{candidate.title}</div>
          {candidate.html === undefined ? (
            <div class="candidate-text">{candidate.text}</div>
          ) : (
            <div class="prose candidate-prose" {...html(candidate.html)} />
          )}
        </>
      )}
      {candidate.check !== undefined &&
        (candidate.check.state === 'checked' ? (
          <div class="candidate-check ok">
            ✓ Checked against the code
            {candidate.anchors.length > 0 && ` · ${candidate.anchors.join(', ')}`}
          </div>
        ) : (
          <div class="candidate-check warn">
            Could not confirm against the code
            {candidate.check.note ? `: ${candidate.check.note}` : '.'}
          </div>
        ))}
      {candidate.merge !== undefined && (
        <div class="muted candidate-note">Merges into the course's QnA {candidate.merge}.</div>
      )}
      <div class="muted candidate-note">
        {sent ? `Written to ${candidate.sentTo}.` : ROUTE[candidate.kind]}
      </div>
      {!sent && !editing && (
        <button
          type="button"
          class="btn btn-quiet candidate-edit-btn"
          onClick={() => setEditing(true)}
        >
          Edit
        </button>
      )}
    </article>
  );
}

function Questions() {
  const app = useApp();
  const [view, setView] = useState<HarvestView | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ written: string[]; message: string } | undefined>(undefined);
  const refreshed = useRef(false);

  useEffect(() => {
    // Opening harvests what is left, once; later changes only read it again.
    const read =
      refreshed.current || !agentAvailability(app).ok ? api.harvest() : api.refreshHarvest();
    refreshed.current = true;
    read.then(setView, () => undefined);
  }, [app.harvestVersion]);

  if (view === undefined) return <p class="muted">Reading what you asked…</p>;
  const cards = view.sources.flatMap((source) =>
    source.candidates.map((candidate) => ({ source, candidate })),
  );
  const extracting = view.sources.filter((s) => s.state === 'extracting');
  const failed = view.sources.filter((s) => s.state === 'failed');
  const toSend = cards.filter(
    ({ candidate }) => candidate.include && candidate.sentTo === undefined,
  );

  return (
    <>
      <p class="muted drawer-intro">
        What your questions and dialogues could give the course, rewritten: about the topic, never
        about you. Your own words stay on this machine; nothing leaves until you send it.
      </p>
      {extracting.map((source) => (
        <div class="muted drawer-status" role="status" key={source.source}>
          <span class="dot pulse" /> Reading “{source.label}”…
        </div>
      ))}
      {view.stale > 0 && extracting.length === 0 && (
        <div class="muted drawer-status">
          {view.stale} conversation{view.stale > 1 ? 's' : ''} to read when the agent is ready.
        </div>
      )}
      {failed.map((source) => (
        <div class="notice" key={source.source}>
          “{source.label}”: {source.failure ?? 'it could not be read.'}
        </div>
      ))}
      {cards.length === 0 && extracting.length === 0 && (
        <p class="muted">
          Nothing yet. Ask about a paragraph, or talk an outcome through: what is worth keeping
          shows here.
        </p>
      )}
      {cards.map(({ source, candidate }) => (
        <Card
          key={`${source.source}/${candidate.id}`}
          source={source}
          candidate={candidate}
          onChange={setView}
        />
      ))}
      {sent !== undefined && (
        <div class="sent-box" role="status">
          <b>Written into the course:</b>
          <ul>
            {sent.written.map((file) => (
              <li key={file}>
                <code>{file}</code>
              </li>
            ))}
          </ul>
          <div class="muted">
            Nothing is committed: share it as your team does. A commit message:{' '}
            <code>{sent.message}</code>
          </div>
        </div>
      )}
      {toSend.length > 0 && (
        <div class="drawer-send">
          <div class="muted">
            Sending writes {toSend.length} file{toSend.length > 1 ? 's' : ''} into{' '}
            <code>drillme/</code> in this folder, nothing more.
          </div>
          <button
            type="button"
            class="btn btn-primary"
            disabled={sending}
            onClick={async () => {
              setSending(true);
              try {
                const result = await api.sendHarvest();
                setView(result.view);
                setSent({ written: result.written, message: result.message });
              } finally {
                setSending(false);
              }
            }}
          >
            Send {toSend.length} to the course
          </button>
        </div>
      )}
    </>
  );
}

/** The Markdown a learner may paste wherever they like: where they are, what they still wonder. */
function Summary() {
  const app = useApp();
  const [view, setView] = useState<HarvestView | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    api.harvest().then(setView, () => undefined);
  }, [app.harvestVersion]);
  const track = currentTrack(app);
  const lessons = lessonsOf(track);
  const read = lessons.filter((id) => app.progress.lessons[id]?.read !== undefined);
  const current = app.progress.current;
  const wondering = (view?.sources ?? [])
    .flatMap((s) => s.candidates)
    .filter((c) => c.kind === 'qna' && c.include)
    .map((c) => c.title);
  const initial = [
    `## ${app.course.title} — where I am`,
    '\n',
    `- Track: ${track?.title ?? '—'}`,
    `- Date: ${new Date().toISOString().slice(0, 10)}`,
    `- Lessons read: ${read.length} of ${lessons.length}${read.length > 0 ? ` (${read.map((id) => app.course.lessons[id]?.title ?? id).join('; ')})` : ''}`,
    current === undefined ? '' : `- Now on: ${app.course.lessons[current]?.title ?? current}`,
    wondering.length === 0 ? '' : '- Still wondering:',
    ...wondering.map((title) => `  - ${title}`),
  ]
    .filter((line) => line !== '')
    .join('\n')
    .replace('\n\n\n', '\n\n');
  const [text, setText] = useState<string | undefined>(undefined);
  return (
    <>
      <p class="muted drawer-intro">
        A summary to paste wherever you like, for a lead or for yourself. Edit it first; nothing is
        sent anywhere.
      </p>
      <textarea
        class="summary-text"
        aria-label="Summary"
        rows={12}
        value={text ?? initial}
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button
        type="button"
        class="btn btn-primary"
        onClick={async () => {
          await navigator.clipboard.writeText(text ?? initial);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </>
  );
}

/** "What I asked": the candidates harvested from the learner's conversations, and a summary. */
export function AskedDrawer({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'questions' | 'summary'>('questions');
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <div class="drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside class="drawer" aria-label="What I asked" tabIndex={-1} ref={ref}>
        <div class="drawer-head">
          <h2>What I asked</h2>
          <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div class="tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'questions'}
            class={tab === 'questions' ? 'tab on' : 'tab'}
            onClick={() => setTab('questions')}
          >
            Questions
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'summary'}
            class={tab === 'summary' ? 'tab on' : 'tab'}
            onClick={() => setTab('summary')}
          >
            Summary
          </button>
        </div>
        <div class="drawer-body">{tab === 'questions' ? <Questions /> : <Summary />}</div>
      </aside>
    </>
  );
}
