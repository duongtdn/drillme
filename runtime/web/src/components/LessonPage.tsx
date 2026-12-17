import { useEffect, useRef, useState } from 'preact/hooks';
import type { LessonView } from '../../../src/shared/types';
import { api } from '../api';
import { Changed, Info, Offline, Warn } from '../icons';
import { lessonPath, onLink } from '../router';
import { currentTrack, lessonState, lessonsOf, useApp } from '../state';
import { EarlierThreads, Prose } from './Ask';
import { DialogueCard, FindInCode } from './agentForms';
import { Behaviour } from './Behaviour';
import { Code, Diagram, Heading, Unsupported } from './blocks';
import { CodeTour } from './CodeTour';
import { Feedback } from './Feedback';
import { Check, Stepper } from './forms';
import { Sidebar } from './Sidebar';
import { Widget } from './Widget';

const html = (value: string) => ({ dangerouslySetInnerHTML: { __html: value } });

/** One banner at a time, the most urgent first: what happened and the one thing to do. */
function Banner({ lesson }: { lesson: LessonView | undefined }) {
  const app = useApp();
  const [checking, setChecking] = useState(false);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem('drillme-untested') ?? '');
  const agent = app.status?.agent;

  if (app.online && agent?.kind === 'needs-trust') {
    return (
      <div class="banner warn" role="status">
        <Warn size={18} color="var(--warn)" />
        <div>
          <b>The agent needs you once.</b> {agent.agent} has not trusted this folder yet. Run{' '}
          <code>claude</code> in <code>{agent.directory}</code>, choose “Yes, I trust this folder”,
          then come back.
        </div>
        <button
          type="button"
          class="btn"
          style={{ borderColor: 'var(--warn)' }}
          disabled={checking}
          onClick={async () => {
            setChecking(true);
            try {
              app.setStatus(await api.checkAgain());
            } finally {
              setChecking(false);
            }
          }}
        >
          {checking ? 'Checking…' : 'Check again'}
        </button>
      </div>
    );
  }
  if (!app.online) {
    return (
      <div class="banner info" role="status">
        <Offline size={18} color="var(--muted)" />
        <div>
          <b>Reading offline.</b> This lesson stays readable; asking, and code read live, need{' '}
          <code>npx drillme serve</code>.
        </div>
      </div>
    );
  }
  if (lesson !== undefined && lessonState(lesson.meta, app.progress) === 'changed') {
    const read = app.progress.lessons[lesson.meta.id]?.read;
    const day = read?.slice(0, 10) ?? '';
    const since = (lesson.meta.changes ?? []).filter((change) => change.at >= day);
    return (
      <div class="banner mint" role="status">
        <Changed size={18} color="var(--mint-text)" />
        <div>
          <b>Changed since you read it</b>
          {read === undefined ? '.' : ` on ${new Date(read).toLocaleDateString()}.`}
          {since.length > 0 && (
            <ul class="changes">
              {since.map((change) => (
                <li key={`${change.at}${change.what}`}>
                  <span class="muted">{change.at}</span> {change.what}
                </li>
              ))}
            </ul>
          )}
          {since.length === 0 && ' Reading it to the end marks it read again.'}
        </div>
        <button
          type="button"
          class="btn"
          onClick={() =>
            api
              .mark(lesson.meta.id, 'read', lesson.meta.version)
              .then(app.setProgress, () => undefined)
          }
        >
          Mark as read again
        </button>
      </div>
    );
  }
  if (lesson?.drift !== undefined) {
    return (
      <div class="banner plain" role="status">
        <Info size={18} color="var(--muted)" />
        <div>
          <b>The code this lesson rests on changed since it was written</b> (
          {lesson.drift.commits > 0
            ? `${lesson.drift.commits} commit${lesson.drift.commits > 1 ? 's' : ''}, `
            : 'uncommitted changes, '}
          {lesson.drift.paths.join(', ')}): parts may be out of date. The code shown is today's.
        </div>
      </div>
    );
  }
  if (
    agent?.kind === 'ready' &&
    !agent.tested &&
    agent.version !== undefined &&
    dismissed !== agent.version
  ) {
    return (
      <div class="banner plain" role="status">
        <Info size={18} color="var(--muted)" />
        <div>
          <b>
            {agent.agent} {agent.version} is newer than drillme has been tested with.
          </b>{' '}
          Everything should work; tell us if something does not.
        </div>
        <button
          type="button"
          class="btn btn-quiet"
          onClick={() => {
            localStorage.setItem('drillme-untested', agent.version ?? '');
            setDismissed(agent.version ?? '');
          }}
        >
          Dismiss
        </button>
      </div>
    );
  }
  return null;
}

function Preparing({ id }: { id: string }) {
  const app = useApp();
  const track = currentTrack(app);
  const ids = lessonsOf(track);
  const meta = app.course.lessons[id];
  const ready = ids.filter((l) => app.course.lessons[l]?.status === 'ready').length;
  const unread = ids
    .filter((l) => lessonState(app.course.lessons[l], app.progress) === 'none')
    .slice(0, 3);
  const group = track?.groups.find((g) => g.lessons.includes(id));
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: '32px',
        alignItems: 'center',
        padding: '36px 0',
      }}
    >
      <div style={{ flex: '1 1 420px' }}>
        <div class="muted" style={{ fontSize: '13px' }}>
          {group?.title}
          {group === undefined ? '' : ' · '}lesson {ids.indexOf(id) + 1}
        </div>
        <h1 class="lesson-title" style={{ fontSize: '26px' }}>
          {meta?.title ?? id}
        </h1>
        <div class="muted" style={{ marginBottom: '16px' }}>
          {app.course.building === id
            ? 'Being written now. It will appear here on its own; nothing to reload.'
            : 'Not written yet. It will appear here on its own once it is built.'}
        </div>
        <div class="bar-track">
          <div class="bar" />
        </div>
        <div class="muted" style={{ fontSize: '13px', marginTop: '10px' }}>
          {ready} of {ids.length} lessons ready
          {app.course.building === id ? ' · this one is next' : ''}
        </div>
      </div>
      {unread.length > 0 && (
        <div class="card" style={{ flex: '1 1 300px', padding: '18px 20px', margin: 0 }}>
          <div class="eyebrow" style={{ marginBottom: '8px' }}>
            Meanwhile
          </div>
          {unread.map((l) => (
            <a
              key={l}
              href={lessonPath(l)}
              onClick={onLink(lessonPath(l))}
              style={{
                display: 'block',
                padding: '6px 0',
                color: 'var(--text)',
                textDecoration: 'none',
              }}
            >
              {app.course.lessons[l]?.title} <span class="muted">· not read yet</span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

export function LessonPage({ id }: { id: string }) {
  const app = useApp();
  const [lesson, setLesson] = useState<LessonView | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const meta = app.course.lessons[id];
  const ready = meta?.status === 'ready';

  // read again when the course changes
  useEffect(() => {
    if (!ready) return;
    let live = true;
    setFailed(false);
    api.lesson(id).then(
      (view) => {
        if (live) setLesson(view);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    api.threads(id).then(
      (threads) => {
        for (const thread of threads) app.putThread(thread);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [id, ready, app.courseVersion]);

  // once per lesson
  useEffect(() => {
    if (ready) api.mark(id, 'opened').then(app.setProgress, () => undefined);
  }, [id, ready]);

  // Read once its end comes into view: no "done" button, nothing gated.
  // once per version shown
  useEffect(() => {
    const marker = end.current;
    if (marker === null || lesson?.meta.id !== id) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        api.mark(id, 'read', lesson.meta.version).then(app.setProgress, () => undefined);
      }
    });
    observer.observe(marker);
    return () => observer.disconnect();
  }, [lesson]);

  const track = currentTrack(app);
  const number = lessonsOf(track).indexOf(id) + 1;
  const shown = lesson?.meta.id === id ? lesson : undefined;

  return (
    <div class="layout">
      <Sidebar current={id} />
      <main class="content">
        <div class="content-inner">
          {meta === undefined ? (
            <p class="muted">There is no such lesson in this course.</p>
          ) : !ready ? (
            <Preparing id={id} />
          ) : shown === undefined ? (
            <p class="muted" role="status">
              {failed
                ? 'This lesson could not be read. Is the server running?'
                : 'Opening the lesson…'}
            </p>
          ) : (
            <>
              <Banner lesson={shown} />
              <div class="muted" style={{ fontSize: '13px' }}>
                {number > 0 ? `Lesson ${number}` : 'Lesson'}
                {shown.outcomes.length > 0 &&
                  ` · Outcome: ${shown.outcomes.map((o) => o.title).join('; ')}`}
              </div>
              <h1 class="lesson-title">{shown.meta.title}</h1>
              <div class="chips">
                {shown.meta.repos.map((repo) => (
                  <span class="chip" key={repo}>
                    {repo}
                  </span>
                ))}
                {shown.meta.minutes !== undefined && (
                  <span class="chip">{shown.meta.minutes} min</span>
                )}
              </div>
              {shown.blocks.map((block) => {
                switch (block.kind) {
                  case 'prose':
                    return <Prose key={block.id} lesson={id} block={block} qna={shown.qna} />;
                  case 'heading':
                    return <Heading key={block.id} block={block} />;
                  case 'code':
                    return <Code key={block.id} block={block} />;
                  case 'diagram':
                    return <Diagram key={block.id} block={block} />;
                  case 'code-tour':
                    return <CodeTour key={block.id} lesson={id} block={block} qna={shown.qna} />;
                  case 'stepper':
                    return <Stepper key={block.id} block={block} />;
                  case 'predict':
                  case 'self-check':
                    return <Check key={block.id} lesson={id} block={block} qna={shown.qna} />;
                  case 'find-in-code':
                    return <FindInCode key={block.id} lesson={id} block={block} />;
                  case 'dialogue':
                    return <DialogueCard key={block.id} lesson={id} block={block} />;
                  case 'widget':
                    return <Widget key={block.id} lesson={id} block={block} qna={shown.qna} />;
                  case 'sequence':
                  case 'states':
                  case 'activity':
                    return <Behaviour key={block.id} block={block} />;
                  default:
                    return <Unsupported key={block.id} block={block} />;
                }
              })}
              {shown.qna.length > 0 && (
                <>
                  <h2 style={{ margin: '32px 0 12px', fontSize: '18px', fontWeight: 600 }}>
                    Questions on this lesson
                  </h2>
                  <div class="faq">
                    {shown.qna.map((qna) => (
                      <details key={qna.id} id={qna.id} open={location.hash === `#${qna.id}`}>
                        <summary>{qna.question}</summary>
                        <div class="answer prose" {...html(qna.answerHtml)} />
                      </details>
                    ))}
                  </div>
                </>
              )}
              <EarlierThreads lesson={shown.meta.id} />
              <Feedback key={shown.meta.id} target={shown.meta.id} what="this lesson" />
              <div ref={end} style={{ height: '1px' }} aria-hidden="true" />
            </>
          )}
        </div>
      </main>
    </div>
  );
}
