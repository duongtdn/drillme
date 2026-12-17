import { cockpitHeaders } from '@duongtdn/agent-cockpit/client';
import type {
  AskThread,
  CourseView,
  DialogueView,
  HarvestView,
  LessonView,
  ProgressView,
  SearchEntry,
  ServerEvent,
  StatusView,
} from '../../src/shared/types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { headers: { ...cockpitHeaders() } };
  if (body !== undefined) {
    init.method = 'POST';
    init.headers = { ...init.headers, 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(path, init);
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new ApiError(response.status, error.error ?? 'failed', error.message);
  }
  return (await response.json()) as T;
}

export const api = {
  course: () => call<CourseView>('/api/course'),
  status: () => call<StatusView>('/api/status'),
  checkAgain: () => call<StatusView>('/api/status/check', {}),
  progress: () => call<ProgressView>('/api/progress'),
  chooseTrack: (track: string) => call<ProgressView>('/api/progress/track', { track }),
  mark: (lesson: string, what: 'opened' | 'read', version?: string) =>
    call<ProgressView>('/api/progress/lesson', { lesson, what, version }),
  lesson: (id: string) => call<LessonView>(`/api/lessons/${encodeURIComponent(id)}`),
  threads: (lesson: string) =>
    call<AskThread[]>(`/api/lessons/${encodeURIComponent(lesson)}/threads`),
  search: () => call<SearchEntry[]>('/api/search'),
  ask: (input: {
    thread?: string;
    lesson: string;
    block: string;
    question: string;
    /** Lines of a code tour's stop, from 1 within the stop. */
    lines?: { stop: number; from: number; to: number };
  }) => call<AskThread>('/api/ask', input),
  chooseModel: (model: string | null) => call<StatusView>('/api/model', { model }),
  files: () => call<string[]>('/api/files'),
  harvest: () => call<HarvestView>('/api/harvest'),
  refreshHarvest: () => call<HarvestView>('/api/harvest/refresh', {}),
  editCandidate: (change: {
    source: string;
    id: string;
    include?: boolean;
    title?: string;
    text?: string;
    dismissed?: boolean;
  }) => call<HarvestView>('/api/harvest/edit', change),
  dismissLeftOut: (lesson?: string) =>
    call<HarvestView>('/api/harvest/dismiss-left-out', lesson === undefined ? {} : { lesson }),
  feedback: (target: string, text: string) =>
    call<{ written: string }>('/api/feedback', { target, text }),
  sendHarvest: () =>
    call<{ written: string[]; message: string; view: HarvestView }>('/api/harvest/send', {}),
  dialogue: (outcome: string) =>
    call<DialogueView | null>(`/api/dialogues/${encodeURIComponent(outcome)}`),
  startDialogue: (outcome: string, lesson: string, fresh: boolean) =>
    call<DialogueView>(`/api/dialogues/${encodeURIComponent(outcome)}/start`, { lesson, fresh }),
  replyDialogue: (outcome: string, reply: 'answer' | 'hint' | 'end', text: string) =>
    call<DialogueView>(`/api/dialogues/${encodeURIComponent(outcome)}/reply`, { reply, text }),
};

/**
 * Follows the server's events, reconnecting after a drop. `online` tells
 * whether the server is reachable: the page keeps reading without it.
 */
export function followEvents(
  onEvent: (event: ServerEvent) => void,
  online: (up: boolean) => void,
): () => void {
  let stopped = false;
  let controller: AbortController | undefined;
  let delay = 500;
  const connect = async () => {
    while (!stopped) {
      controller = new AbortController();
      try {
        const response = await fetch('/api/events', {
          headers: cockpitHeaders(),
          signal: controller.signal,
        });
        if (!response.ok || response.body === null) throw new Error(String(response.status));
        online(true);
        delay = 500;
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let end = buffer.indexOf('\n\n');
          while (end >= 0) {
            const chunk = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = chunk
              .split('\n')
              .filter((line) => line.startsWith('data: '))
              .map((line) => line.slice(6))
              .join('\n');
            if (data !== '') onEvent(JSON.parse(data) as ServerEvent);
            end = buffer.indexOf('\n\n');
          }
        }
      } catch {
        // Dropped or refused: try again below.
      }
      if (stopped) return;
      online(false);
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay = Math.min(delay * 2, 10_000);
    }
  };
  void connect();
  return () => {
    stopped = true;
    controller?.abort();
  };
}
