import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { SearchEntry } from '../../../src/shared/types';
import { api } from '../api';
import { ChevronDown, Logo, Moon, Search, Sun } from '../icons';
import { lessonPath, navigate, onLink, useRoute } from '../router';
import { currentTrack, useApp } from '../state';
import { AskedDrawer } from './AskedDrawer';

function useTheme(): [boolean, () => void] {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const toggle = () => {
    const next = !dark;
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    try {
      localStorage.setItem('drillme-theme', next ? 'dark' : 'light');
    } catch {
      // The choice lasts this visit only.
    }
    setDark(next);
  };
  return [dark, toggle];
}

/** Closes a menu on a click elsewhere or Escape. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) close();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', click);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', click);
      document.removeEventListener('keydown', key);
    };
  }, [open, close]);
  return ref;
}

function TrackSwitcher() {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const track = currentTrack(app);
  if (track === undefined || app.course.tracks.length < 2) {
    return track === undefined ? null : <span class="chip">Track: {track.title}</span>;
  }
  return (
    <div class="menu" ref={ref}>
      <button
        type="button"
        class="btn"
        style={{ background: 'var(--surface-2)' }}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Track: {track.title}
        <ChevronDown size={14} />
      </button>
      {open && (
        <div class="menu-list" role="listbox" aria-label="Tracks">
          {app.course.tracks.map((t) => (
            <button
              type="button"
              key={t.id}
              role="option"
              aria-selected={t.id === track.id}
              class="menu-item"
              onClick={async () => {
                setOpen(false);
                app.setProgress(await api.chooseTrack(t.id));
              }}
            >
              <div style={{ fontWeight: 600 }}>{t.title}</div>
              <div class="muted" style={{ fontSize: '13px' }}>
                {t.for}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The model for new questions and dialogues: the agent's list, its own default first. */
function ModelPicker() {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const status = app.status;
  if (status === undefined || status.agent.kind === 'no-agent') return null;
  const choices: { id: string | null; label: string; hint?: string }[] = [
    { id: null, label: 'Default', hint: `${status.agent.agent}'s own setting` },
    ...status.models.map((m) => ({ id: m.id, label: m.label })),
  ];
  const current = choices.find((c) => c.id === (status.model ?? null)) ?? choices[0];
  return (
    <div class="menu" ref={ref}>
      <button
        type="button"
        class="btn"
        style={{ background: 'var(--surface-2)' }}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="The model for new questions and dialogues; a conversation keeps its own"
        onClick={() => setOpen(!open)}
      >
        Model: {current?.label}
        <ChevronDown size={14} />
      </button>
      {open && (
        <div class="menu-list" role="listbox" aria-label="Models">
          <div class="menu-item muted" style={{ fontSize: '13px', cursor: 'default' }}>
            For new questions and dialogues. A conversation keeps the model it started on.
          </div>
          {choices.map((c) => (
            <button
              type="button"
              key={c.id ?? 'default'}
              role="option"
              aria-selected={c.id === (status.model ?? null)}
              class="menu-item"
              onClick={async () => {
                setOpen(false);
                app.setStatus(await api.chooseModel(c.id));
              }}
            >
              <div style={{ fontWeight: 600 }}>{c.label}</div>
              {c.hint !== undefined && (
                <div class="muted" style={{ fontSize: '13px' }}>
                  {c.hint}
                </div>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SearchBox() {
  const app = useApp();
  const [index, setIndex] = useState<SearchEntry[] | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useDismiss(open, () => setOpen(false));

  // read again when the course changes
  useEffect(() => setIndex(undefined), [app.courseVersion]);

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0 || index === undefined) return [];
    return index
      .map((entry) => {
        const title = entry.title.toLowerCase();
        const text = entry.text.toLowerCase();
        let score = 0;
        for (const word of words) {
          if (title.includes(word)) score += 3;
          else if (text.includes(word)) score += 1;
          else return { entry, score: 0 };
        }
        return { entry, score };
      })
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((hit) => hit.entry);
  }, [query, index]);

  const go = (entry: SearchEntry) => {
    setOpen(false);
    setQuery('');
    if (entry.kind === 'lesson') navigate(lessonPath(entry.id));
    else if (entry.lesson !== undefined) navigate(`${lessonPath(entry.lesson)}#${entry.id}`);
  };

  return (
    <div class="menu" ref={ref}>
      <label class="search">
        <Search size={15} />
        <input
          aria-label="Search lessons and QnA"
          placeholder="Search lessons and QnA"
          value={query}
          onFocus={async () => {
            setOpen(true);
            if (index === undefined) setIndex(await api.search().catch(() => []));
          }}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') setActive(Math.min(active + 1, results.length - 1));
            else if (event.key === 'ArrowUp') setActive(Math.max(active - 1, 0));
            else if (event.key === 'Enter' && results[active] !== undefined) go(results[active]);
            else return;
            event.preventDefault();
          }}
        />
      </label>
      {open && query.trim() !== '' && (
        <div class="menu-list" role="listbox" aria-label="Results" style={{ width: '100%' }}>
          {results.length === 0 && (
            <div class="menu-item muted">{index === undefined ? 'Loading…' : 'Nothing found.'}</div>
          )}
          {results.map((entry, i) => (
            <button
              type="button"
              key={entry.id}
              role="option"
              aria-selected={i === active}
              class="menu-item"
              onClick={() => go(entry)}
            >
              <div class="eyebrow" style={{ fontSize: '11px' }}>
                {entry.kind === 'lesson' ? 'Lesson' : 'QnA'}
              </div>
              <div>{entry.title}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The agent's state, always in view: ready, thinking, needs you, offline or none found. */
export function AgentPill() {
  const app = useApp();
  const thinking = [...app.threads.values()].some((thread) => thread.state === 'thinking');
  const agent = app.status?.agent;
  let dot = 'dot';
  let label: string;
  if (!app.online) {
    dot = 'dot off';
    label = 'Reading offline';
  } else if (agent === undefined) {
    dot = 'dot off';
    label = 'Connecting…';
  } else if (agent.kind === 'no-agent') {
    dot = 'dot off';
    label = 'No agent found';
  } else if (agent.kind === 'needs-trust') {
    dot = 'dot warn';
    label = `${agent.agent} needs you`;
  } else if (thinking) {
    dot = 'dot pulse';
    label = `Thinking · ${agent.agent}`;
  } else {
    label = `Agent ready · ${agent.agent}`;
  }
  return (
    <span class="pill" role="status">
      <span class={dot} />
      {label}
    </span>
  );
}

export function Header({ withCourse }: { withCourse: boolean }) {
  const app = useApp();
  const [dark, toggle] = useTheme();
  const [asked, setAsked] = useState(false);
  const route = useRoute();
  const [waiting, setWaiting] = useState(0);
  // What waits for a decision in "What I asked": counted again when it changes or the drawer closes.
  useEffect(() => {
    if (!withCourse || asked) return;
    api.harvest().then(
      (view) =>
        setWaiting(
          view.sources
            .flatMap((source) => source.candidates)
            .filter((c) => c.sentTo === undefined && c.dismissed !== true).length,
        ),
      () => undefined,
    );
  }, [withCourse, asked, app.harvestVersion]);
  return (
    <header class="header">
      <a class="brand" href="/" onClick={onLink('/')}>
        <Logo size={22} color="var(--mint-text)" />
        <b>drillme</b>
        {withCourse && (
          <>
            <span class="muted">/</span>
            <span class="muted">{app.course.project}</span>
          </>
        )}
      </a>
      {withCourse && <TrackSwitcher />}
      <div class="spacer" />
      {withCourse && <SearchBox />}
      {withCourse && (
        <button type="button" class="btn" aria-expanded={asked} onClick={() => setAsked(true)}>
          What I asked{waiting > 0 && <span class="count-badge">{waiting}</span>}
        </button>
      )}
      {withCourse && <ModelPicker />}
      <AgentPill />
      <button
        type="button"
        class="icon-btn"
        aria-label={dark ? 'Switch to the light theme' : 'Switch to the dark theme'}
        onClick={toggle}
      >
        {dark ? <Sun /> : <Moon />}
      </button>
      {asked && (
        <AskedDrawer
          onClose={() => setAsked(false)}
          {...(route.page === 'lesson' ? { lesson: route.id } : {})}
        />
      )}
    </header>
  );
}
