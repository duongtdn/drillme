import { useState } from 'preact/hooks';
import { Changed, Check, Chevron, Clock, Here } from '../icons';
import { lessonPath, onLink } from '../router';
import { currentTrack, type LessonState, lessonState, lessonsOf, useApp } from '../state';

const LABEL: Record<LessonState | 'current', string> = {
  read: 'Read',
  changed: 'Changed since you read it',
  preparing: 'In preparation',
  current: 'You are here',
  none: 'Not read yet',
};

function StateIcon({ state, current }: { state: LessonState; current: boolean }) {
  const label = current ? LABEL.current : LABEL[state];
  const color =
    current || state === 'changed'
      ? 'var(--mint-text)'
      : state === 'read'
        ? 'var(--ok)'
        : 'var(--muted)';
  return (
    <span class="state-icon" title={state === 'none' ? undefined : label} style={{ color }}>
      {current ? (
        <Here label={label} />
      ) : state === 'read' ? (
        <Check label={label} />
      ) : state === 'changed' ? (
        <Changed label={label} />
      ) : state === 'preparing' ? (
        <Clock label={label} />
      ) : (
        <span class="sr-only">{label}</span>
      )}
    </span>
  );
}

/** The track's lessons, in collapsible groups that follow the project's structure, each lesson's state an icon. */
export function Sidebar({ current }: { current: string | undefined }) {
  const app = useApp();
  const track = currentTrack(app);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  if (track === undefined) return null;
  const all = lessonsOf(track);
  const readCount = (ids: string[]) =>
    ids.filter((id) => {
      const state = lessonState(app.course.lessons[id], app.progress);
      return state === 'read' || state === 'changed';
    }).length;

  return (
    <nav class="sidebar" aria-label="Lessons in this track">
      <div class="eyebrow" style={{ marginBottom: '4px' }}>
        {track.title}
      </div>
      <div class="muted" style={{ fontSize: '13px', marginBottom: '18px' }}>
        {readCount(all)} of {all.length} read · suggested order
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {track.groups.map((group) => {
          // A group holding the current lesson starts open, whatever was toggled.
          const open = !(closed[group.title] ?? false) || group.lessons.includes(current ?? '');
          return (
            <div key={group.title}>
              <button
                type="button"
                class="group-toggle"
                aria-expanded={open}
                onClick={() => setClosed({ ...closed, [group.title]: open })}
              >
                <Chevron size={12} style={{ transform: open ? 'rotate(90deg)' : 'none' }} />
                <span style={{ flex: 1, fontSize: '13px', fontWeight: 600 }}>{group.title}</span>
                <span class="muted" style={{ fontSize: '12px' }}>
                  {readCount(group.lessons)}/{group.lessons.length}
                </span>
              </button>
              {open && (
                <div class="group-lessons">
                  {group.lessons.map((id) => {
                    const meta = app.course.lessons[id];
                    const state = lessonState(meta, app.progress);
                    const here = id === current;
                    return (
                      <a
                        key={id}
                        href={lessonPath(id)}
                        onClick={onLink(lessonPath(id))}
                        class={`lesson-link${here ? ' current' : ''}${state === 'preparing' ? ' preparing' : ''}`}
                        aria-current={here ? 'page' : undefined}
                      >
                        <span style={{ flex: 1 }}>{meta?.title ?? id}</span>
                        <StateIcon state={state} current={here} />
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div class="legend" aria-hidden="true">
        <span>
          <Check size={13} color="var(--ok)" />
          Read
        </span>
        <span>
          <Changed size={13} color="var(--mint-text)" />
          Changed
        </span>
        <span>
          <Clock size={13} />
          Soon
        </span>
      </div>
    </nav>
  );
}
