import type { CourseView, LessonMeta, SearchEntry, TrackView } from '../shared/types.js';
import { metaOf, qnaOf } from './lesson.js';
import type { Course } from './load.js';

/** A readable title for a lesson that has no file yet: `lesson.the-review-page` → "The review page". */
function titleFromId(id: string): string {
  const words = (id.split('.').pop() ?? id).replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What the page needs to draw the course: its tracks, their groups and every lesson's state. */
export function courseView(course: Course): CourseView {
  const lessons: Record<string, LessonMeta> = {};
  for (const lesson of course.lessons.values()) lessons[lesson.id] = metaOf(course, lesson);

  const lessonsOf = (outcomeId: string): string[] => {
    const outcome = course.outcomes.get(outcomeId);
    if (outcome === undefined) return [];
    // Planned lessons with no file yet are in preparation; lessons that
    // name the outcome without being listed come after the listed ones.
    for (const id of outcome.lessons) {
      lessons[id] ??= {
        id,
        title: titleFromId(id),
        outcomes: [outcomeId],
        refs: [],
        status: 'preparing',
        repos: [],
      };
    }
    const extra = [...course.lessons.values()]
      .filter(
        (lesson) => lesson.outcomes.includes(outcomeId) && !outcome.lessons.includes(lesson.id),
      )
      .map((lesson) => lesson.id);
    return [...outcome.lessons, ...extra];
  };

  const tracks: TrackView[] = course.tracks.map((track) => {
    const outcomeIds = track.groups.flatMap((group) => group.outcomes);
    const view: TrackView = {
      id: track.id,
      title: track.title,
      for: track.for,
      outcomes: outcomeIds.flatMap((id) => {
        const outcome = course.outcomes.get(id);
        return outcome === undefined ? [] : [{ id, title: outcome.title }];
      }),
      groups: track.groups.map((group) => {
        const ids: string[] = [];
        for (const outcome of group.outcomes) {
          for (const id of lessonsOf(outcome)) if (!ids.includes(id)) ids.push(id);
        }
        return { title: group.title, lessons: ids };
      }),
    };
    if (track.minutes !== undefined) view.minutes = track.minutes;
    return view;
  });

  const builtFrom: Record<string, string> = {};
  for (const repo of course.state.repos)
    if (repo.sha !== undefined) builtFrom[repo.name] = repo.sha;

  const view: CourseView = {
    format: course.state.format,
    mode: course.state.mode,
    project: course.project,
    title: course.title,
    summary: course.summary,
    repos: course.state.repos.map((repo) => ({ name: repo.name, readOnly: repo.readOnly })),
    builtFrom,
    tracks,
    lessons,
  };
  if (course.state.updatedAt !== undefined) view.updatedAt = course.state.updatedAt;
  if (course.state.building !== undefined) view.building = course.state.building;
  return view;
}

const plain = (markdown: string) =>
  markdown
    .replace(/^:{2,}.*$/gm, '')
    .replace(/:ref\[([^\]]*)\]\{[^}]*\}/g, '$1')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[#*_`>[\]()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** What the header's search looks through: lessons and reviewed QnA, as plain text. */
export function searchIndex(course: Course): SearchEntry[] {
  const lessonOf = (id: string) =>
    [...course.lessons.values()].find((lesson) => qnaOf(course, lesson).some((q) => q.id === id))
      ?.id;
  return [
    ...[...course.lessons.values()].map(
      (lesson): SearchEntry => ({
        kind: 'lesson',
        id: lesson.id,
        title: lesson.title,
        text: plain(lesson.body),
      }),
    ),
    ...course.qna.map((qna): SearchEntry => {
      const entry: SearchEntry = {
        kind: 'qna',
        id: qna.id,
        title: qna.question,
        text: plain(qna.body),
      };
      const lesson = lessonOf(qna.id);
      if (lesson !== undefined) entry.lesson = lesson;
      return entry;
    }),
  ];
}
