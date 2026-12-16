import { useState } from 'preact/hooks';
import { api } from '../api';
import { Arrow } from '../icons';
import { lessonPath, navigate } from '../router';
import { currentTrack, lessonsOf, useApp } from '../state';
import { Feedback } from './Feedback';

/** First open: the course, its repositories, and one card per track. */
export function Welcome() {
  const app = useApp();
  const { course } = app;
  const [chosen, setChosen] = useState(currentTrack(app)?.id);
  const track = course.tracks.find((t) => t.id === chosen);
  const lessons = lessonsOf(track);
  // Back where the learner left off, in this track; else its first lesson ready.
  const current = app.progress.current;
  const resume =
    current !== undefined &&
    lessons.includes(current) &&
    course.lessons[current]?.status === 'ready';
  const first = resume ? current : lessons.find((id) => course.lessons[id]?.status === 'ready');
  /** Whether another track holds some of this track's lessons. */
  const shared = (id: string) => {
    const own = lessonsOf(course.tracks.find((t) => t.id === id));
    return course.tracks.some((t) => t.id !== id && lessonsOf(t).some((l) => own.includes(l)));
  };

  const start = async () => {
    if (chosen === undefined) return;
    app.setProgress(await api.chooseTrack(chosen));
    if (first !== undefined) navigate(lessonPath(first));
  };

  const meta = [
    course.project,
    course.mode === 'team' ? 'team course' : 'your course',
    course.updatedAt === undefined ? undefined : `updated ${course.updatedAt}`,
    ...Object.entries(course.behind ?? {}).map(
      ([repo, commits]) => `${repo} ${commits} commit${commits > 1 ? 's' : ''} ahead of the course`,
    ),
  ].filter(Boolean);

  return (
    <main class="welcome">
      <div class="muted mono" style={{ fontSize: '13px' }}>
        {meta.join(' · ')}
      </div>
      <h1>{course.title}</h1>
      {course.summary !== '' && (
        <p class="muted" style={{ margin: '0 0 8px', maxWidth: '760px', fontSize: '17px' }}>
          {course.summary}
        </p>
      )}
      <div class="chips" style={{ margin: '18px 0 44px' }}>
        {course.repos.map((repo) => (
          <span
            key={repo.name}
            class="chip outline"
            style={{ color: repo.readOnly ? 'var(--muted)' : 'var(--text)' }}
            title={repo.readOnly ? 'Read only' : undefined}
          >
            {repo.name}
          </span>
        ))}
      </div>

      {course.tracks.length === 0 ? (
        <p class="muted">This course has no track yet: it is still being planned.</p>
      ) : (
        <>
          <h2 style={{ margin: '0 0 4px', fontSize: '20px' }}>Where do you start?</h2>
          <p class="muted" style={{ margin: '0 0 20px', fontSize: '14px' }}>
            Pick the track that matches your first work. You can switch any time; a lesson you read
            counts in every track.
          </p>
          <div class="tracks" role="radiogroup" aria-label="Tracks">
            {course.tracks.map((t) => {
              const ids = lessonsOf(t);
              const ready = ids.filter((id) => course.lessons[id]?.status === 'ready').length;
              const details = [
                `${ids.length} lessons${ready < ids.length ? ` (${ready} ready)` : ''}`,
                `${t.groups.length} groups`,
                t.minutes === undefined ? undefined : `about ${t.minutes} min`,
                course.tracks.length > 1 && shared(t.id) ? 'some lessons shared' : undefined,
              ].filter(Boolean);
              return (
                <button
                  type="button"
                  key={t.id}
                  class="track-card"
                  role="radio"
                  aria-checked={t.id === chosen}
                  onClick={() => setChosen(t.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span class="radio" />
                    <span style={{ fontSize: '18px', fontWeight: 600 }}>{t.title}</span>
                  </div>
                  {t.for !== '' && (
                    <div class="muted" style={{ fontSize: '14px' }}>
                      {t.for}
                    </div>
                  )}
                  <div class="eyebrow">You will be able to</div>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      fontSize: '14px',
                    }}
                  >
                    {t.outcomes.slice(0, 4).map((outcome) => (
                      <div key={outcome.id} style={{ display: 'flex', gap: '8px' }}>
                        <Arrow
                          color="var(--mint-text)"
                          style={{ flex: 'none', marginTop: '3px' }}
                        />
                        <span>{outcome.title}</span>
                      </div>
                    ))}
                    {t.outcomes.length > 4 && (
                      <div class="muted">and {t.outcomes.length - 4} more</div>
                    )}
                  </div>
                  <div
                    class="muted"
                    style={{
                      marginTop: 'auto',
                      paddingTop: '12px',
                      borderTop: '1px solid var(--border)',
                      fontSize: '13px',
                    }}
                  >
                    {details.join(' · ')}
                  </div>
                </button>
              );
            })}
          </div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '16px',
              alignItems: 'center',
              marginTop: '32px',
            }}
          >
            <button
              type="button"
              class="btn btn-primary"
              style={{ minHeight: '48px', padding: '10px 22px', borderRadius: '10px' }}
              disabled={first === undefined}
              onClick={start}
            >
              {first === undefined
                ? 'The first lesson is being written'
                : `${resume ? 'Continue with' : 'Start with'} “${course.lessons[first]?.title ?? first}”`}
              {first !== undefined && <Arrow />}
            </button>
            {track !== undefined && (
              <span class="muted" style={{ fontSize: '14px' }}>
                {lessons.length} lessons
                {track.minutes === undefined ? '' : ` · about ${track.minutes} min`}
              </span>
            )}
          </div>
          {track !== undefined && (
            <Feedback key={track.id} target={track.id} what={`the track “${track.title}”`} />
          )}
          {course.mode === 'solo' && <AnotherGoal />}
        </>
      )}
    </main>
  );
}

/**
 * Solo: a learner with another reason to learn gets a new track from
 * `/drillme:plan`, run in their agent: this card writes the command.
 */
function AnotherGoal() {
  const [goal, setGoal] = useState('');
  const [copied, setCopied] = useState(false);
  const text = goal.trim().replace(/"/g, "'");
  const command = `/drillme:plan "${text || 'what you want to be able to do'}"`;
  return (
    <section class="another-goal">
      <h3>Learning for another reason?</h3>
      <p class="muted">
        Say what you want to be able to do. Your agent adds a track for it and writes its lessons;
        your track and what you read stay.
      </p>
      <input
        class="input"
        type="text"
        value={goal}
        placeholder="e.g. review pull requests on the report script"
        aria-label="What you want to be able to do"
        onInput={(event) => {
          setGoal((event.target as HTMLInputElement).value);
          setCopied(false);
        }}
      />
      <div class="command">
        <code>{command}</code>
        <button
          type="button"
          class="btn"
          disabled={text === ''}
          onClick={async () => {
            await navigator.clipboard.writeText(command);
            setCopied(true);
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p class="muted" style={{ fontSize: '13px', margin: 0 }}>
        Run it in Claude Code, in this project's folder. The new track shows here once it is
        planned.
      </p>
    </section>
  );
}
