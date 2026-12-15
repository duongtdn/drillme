import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './styles.css';
import { render } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import type { AskThread, CourseView, ProgressView, StatusView } from '../../src/shared/types';
import { ApiError, api, followEvents } from './api';
import { Header } from './components/Header';
import { LessonPage } from './components/LessonPage';
import { Welcome } from './components/Welcome';
import { useRoute } from './router';
import { AppContext, type AppState } from './state';

type Loaded = { course: CourseView; progress: ProgressView };

function App() {
  const route = useRoute();
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined);
  const [failure, setFailure] = useState<'no-token' | 'unreachable' | undefined>(undefined);
  const [status, setStatus] = useState<StatusView | undefined>(undefined);
  const [online, setOnline] = useState(true);
  const [threads, setThreads] = useState(new Map<string, AskThread>());
  const [reading, setReading] = useState(new Map<string, string>());
  const [courseVersion, setCourseVersion] = useState(0);

  const load = useCallback(async () => {
    try {
      const [course, progress] = await Promise.all([api.course(), api.progress()]);
      setLoaded({ course, progress });
      setFailure(undefined);
    } catch (error) {
      setFailure(error instanceof ApiError && error.status === 401 ? 'no-token' : 'unreachable');
    }
  }, []);

  const putThread = useCallback((thread: AskThread) => {
    setThreads((old) => new Map(old).set(thread.id, thread));
    if (thread.state !== 'thinking') {
      setReading((old) => {
        const next = new Map(old);
        next.delete(thread.id);
        return next;
      });
    }
  }, []);

  useEffect(() => {
    void load();
    return followEvents(
      (event) => {
        if (event.type === 'status') setStatus(event.status);
        else if (event.type === 'thread') putThread(event.thread);
        else if (event.type === 'reading') {
          setReading((old) => new Map(old).set(event.thread, event.summary));
        } else if (event.type === 'course-changed') {
          api.course().then(
            (course) => {
              setLoaded((old) => (old === undefined ? old : { ...old, course }));
              setCourseVersion((v) => v + 1);
            },
            () => undefined,
          );
        }
      },
      (up) => {
        setOnline(up);
        if (up) void load();
      },
    );
  }, [load, putThread]);

  const state = useMemo<AppState | undefined>(
    () =>
      loaded === undefined
        ? undefined
        : {
            course: loaded.course,
            progress: loaded.progress,
            status,
            online,
            threads,
            reading,
            courseVersion,
            setProgress: (progress) =>
              setLoaded((old) => (old === undefined ? old : { ...old, progress })),
            setStatus,
            putThread,
          },
    [loaded, status, online, threads, reading, courseVersion, putThread],
  );

  useEffect(() => {
    if (state === undefined) return;
    const lesson = route.page === 'lesson' ? state.course.lessons[route.id]?.title : undefined;
    document.title =
      lesson === undefined ? `${state.course.title} · drillme` : `${lesson} · drillme`;
  }, [state, route]);

  if (state === undefined) {
    return (
      <main class="welcome">
        {failure === 'no-token' ? (
          <>
            <h1>Open the link drillme printed</h1>
            <p class="muted">
              This page needs the link with its key, printed by <code>npx drillme serve</code> when
              it started. Open that link once; the page remembers it.
            </p>
          </>
        ) : failure === 'unreachable' ? (
          <>
            <h1>The course server is not running</h1>
            <p class="muted">
              Start it in the project's folder with <code>npx drillme serve</code>, then open the
              link it prints.
            </p>
          </>
        ) : (
          <p class="muted">Opening the course…</p>
        )}
      </main>
    );
  }

  return (
    <AppContext.Provider value={state}>
      <Header withCourse={route.page === 'lesson'} />
      {route.page === 'lesson' ? <LessonPage id={route.id} /> : <Welcome />}
    </AppContext.Provider>
  );
}

const root = document.getElementById('app');
if (root !== null) render(<App />, root);
