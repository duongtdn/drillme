import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type {
  AskThread,
  CourseView,
  DialogueView,
  LessonMeta,
  ProgressView,
  StatusView,
  TrackView,
} from '../../src/shared/types';

export interface AppState {
  course: CourseView;
  progress: ProgressView;
  status: StatusView | undefined;
  /** Whether the server answers: the page reads on without it. */
  online: boolean;
  threads: Map<string, AskThread>;
  /** The dialogues opened, by outcome. */
  dialogues: Map<string, DialogueView>;
  /** What the agent is reading now, by thread. */
  reading: Map<string, string>;
  /** Bumped when the harvest changes, so "What I asked" reads it again. */
  harvestVersion: number;
  /** Bumped when the course folder changes, so open lessons read again. */
  courseVersion: number;
  setProgress(progress: ProgressView): void;
  setStatus(status: StatusView): void;
  putThread(thread: AskThread): void;
  putDialogue(dialogue: DialogueView): void;
}

export const AppContext = createContext<AppState | undefined>(undefined);

export function useApp(): AppState {
  const state = useContext(AppContext);
  if (state === undefined) throw new Error('No app state.');
  return state;
}

/** The track the learner chose, else the first. */
export function currentTrack(state: Pick<AppState, 'course' | 'progress'>): TrackView | undefined {
  return (
    state.course.tracks.find((track) => track.id === state.progress.track) ?? state.course.tracks[0]
  );
}

export function lessonsOf(track: TrackView | undefined): string[] {
  return track?.groups.flatMap((group) => group.lessons) ?? [];
}

export type LessonState = 'read' | 'changed' | 'preparing' | 'none';

/** A lesson's state for the learner: read, changed since read, in preparation, or not read. */
export function lessonState(meta: LessonMeta | undefined, progress: ProgressView): LessonState {
  if (meta === undefined || meta.status === 'preparing') return 'preparing';
  const read = progress.lessons[meta.id];
  if (read?.read === undefined) return 'none';
  if (read.version !== undefined && meta.version !== undefined && read.version !== meta.version) {
    return 'changed';
  }
  return 'read';
}

/** Whether the agent can answer now, and if not, why, in the learner's words. */
export function agentAvailability(state: AppState): { ok: true } | { ok: false; reason: string } {
  if (!state.online) return { ok: false, reason: 'The server is not running.' };
  const agent = state.status?.agent;
  if (agent === undefined) return { ok: false, reason: 'Connecting…' };
  if (agent.kind === 'ready') return { ok: true };
  if (agent.kind === 'needs-trust') {
    return { ok: false, reason: `${agent.agent} has not trusted this folder yet.` };
  }
  return { ok: false, reason: agent.reason };
}
