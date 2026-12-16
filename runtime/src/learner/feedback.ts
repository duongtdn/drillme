import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Course } from '../course/load.js';

export const MOST_FEEDBACK = 4000;

/** What feedback may be about: a lesson, a track, or the course as a whole. */
export function feedbackTarget(
  course: Course,
  target: string,
): { id: string; title: string } | undefined {
  if (target === 'course') return { id: 'course', title: course.title };
  const lesson = course.lessons.get(target);
  if (lesson !== undefined) return { id: lesson.id, title: lesson.title };
  const track = course.tracks.find((t) => t.id === target);
  if (track !== undefined) return { id: track.id, title: track.title };
  return undefined;
}

/**
 * Writes a reader's feedback to `drillme/inbox/`, as a note of kind
 * `feedback` on its target: `/drillme:update` reworks the lesson, or the
 * plan for a track or the course, through the course's review.
 */
export async function writeFeedback(
  course: Course,
  target: { id: string; title: string },
  text: string,
): Promise<string> {
  const base = `feedback-${target.id.replace(/^[a-z]+\./, '').replace(/[^a-z0-9-]+/g, '-')}`;
  let name = base;
  for (let n = 2; ; n++) {
    try {
      await readFile(join(course.folder, 'inbox', `${name}.md`));
      name = `${base}-${n}`;
    } catch {
      break;
    }
  }
  const front = {
    id: `inbox.${name}`,
    kind: 'feedback',
    refs: [target.id],
    from: 'reader',
    at: new Date().toISOString().slice(0, 10),
  };
  const yaml = Object.entries(front)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join('\n');
  await mkdir(join(course.folder, 'inbox'), { recursive: true });
  await writeFile(
    join(course.folder, 'inbox', `${name}.md`),
    `---\n${yaml}\n---\n\n# Feedback on “${target.title}”\n\n${text.trim()}\n`,
  );
  return `drillme/inbox/${name}.md`;
}
