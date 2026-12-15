import { AnchorProblem, resolveAnchor } from '../course/anchors.js';
import { renderLesson } from '../course/lesson.js';
import type { Course } from '../course/load.js';

export interface Finding {
  level: 'error' | 'warning' | 'note';
  /** The file, from the course folder, or the course itself. */
  where: string;
  message: string;
}

/** Directives the runtime draws; any other shows as a notice in its place. */
const DRAWN = new Set(['diagram', 'code-tour']);

/**
 * Everything wrong with a course that the runtime can tell without an
 * agent: the loader's problems, every map anchor resolved against the
 * working tree, every lesson rendered (references, diagrams, code tours),
 * lessons still to write.
 */
export async function checkCourse(course: Course): Promise<Finding[]> {
  const findings: Finding[] = course.problems.map((message) => ({
    level: 'error',
    where: 'course',
    message,
  }));

  for (const entity of course.entities.values()) {
    for (const [name, anchor] of Object.entries(entity.anchors)) {
      const label = `anchor ${name} (${anchor.path}${anchor.symbol ? `#${anchor.symbol}` : ''}${anchor.marker ? ` "${anchor.marker}"` : ''})`;
      try {
        const code = await resolveAnchor(course, anchor);
        if (code.source === 'built') {
          findings.push({
            level: 'warning',
            where: entity.file,
            message: `${label} is found only at the build's commit: the code moved.`,
          });
        }
      } catch (error) {
        if (!(error instanceof AnchorProblem)) throw error;
        findings.push({
          level: 'error',
          where: entity.file,
          message: `${label}: ${error.message}`,
        });
      }
    }
  }

  for (const lesson of course.lessons.values()) {
    const view = await renderLesson(course, lesson);
    for (const block of view.blocks) {
      if (block.kind === 'prose') {
        for (const ref of block.refs) {
          if (!course.entities.has(ref) && !course.outcomes.has(ref) && !course.lessons.has(ref)) {
            findings.push({
              level: 'error',
              where: lesson.file,
              message: `:ref to ${ref}, which does not exist.`,
            });
          }
        }
      } else if (block.kind === 'diagram' && block.problem !== undefined) {
        findings.push({
          level: 'error',
          where: lesson.file,
          message: `diagram "${block.title}": ${block.problem}`,
        });
      } else if (block.kind === 'diagram' && block.nodes.length === 0) {
        findings.push({
          level: 'error',
          where: lesson.file,
          message: `diagram "${block.title}" draws nothing.`,
        });
      } else if (block.kind === 'code-tour') {
        if (block.stops.length === 0) {
          findings.push({
            level: 'error',
            where: lesson.file,
            message: `code tour "${block.title}" has no stop.`,
          });
        }
        for (const stop of block.stops) {
          if (stop.problem !== undefined) {
            findings.push({
              level: 'error',
              where: lesson.file,
              message: `code tour stop ${stop.anchor}: ${stop.problem}`,
            });
          } else if (stop.truncated) {
            findings.push({
              level: 'warning',
              where: lesson.file,
              message: `code tour stop ${stop.anchor} is cut at 60 lines: anchor something smaller.`,
            });
          }
        }
      } else if (block.kind === 'unsupported' && !DRAWN.has(block.name)) {
        findings.push({
          level: 'warning',
          where: lesson.file,
          message: `:::${block.name} is not drawn by this runtime: the page shows a notice in its place.`,
        });
      }
    }
  }

  for (const outcome of course.outcomes.values()) {
    const missing = outcome.lessons.filter((id) => !course.lessons.has(id));
    if (missing.length > 0) {
      findings.push({
        level: 'note',
        where: outcome.id,
        message: `to write: ${missing.join(', ')}`,
      });
    }
    if (outcome.lessons.length === 0) {
      findings.push({ level: 'note', where: outcome.id, message: 'lists no lesson yet.' });
    }
  }
  return findings;
}
