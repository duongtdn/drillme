import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { AnchorProblem, resolveAnchor } from '../course/anchors.js';
import { courseDrift } from '../course/drift.js';
import { renderLesson } from '../course/lesson.js';
import type { Course } from '../course/load.js';
import { widgetProblems } from '../course/widget.js';

export interface Finding {
  level: 'error' | 'warning' | 'note';
  /** The file, from the course folder, or the course itself. */
  where: string;
  message: string;
}

/** A stop longer than this, with no parts, is noted: its blocks deserve notes beside the code. */
export const PARTS_FROM = 8;

/** Directives the runtime draws; any other shows as a notice in its place. */
export const DRAWN = new Set([
  'widget',
  'sequence',
  'states',
  'activity',
  'diagram',
  'code-tour',
  'stepper',
  'predict',
  'self-check',
  'find-in-code',
  'dialogue',
]);

/** `<!-- planned: :::stepper{…}; … -->`: a form written as prose until the runtime drew it. */
const PLANNED = /<!--\s*planned:\s*:{2,3}([\w-]+)/g;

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

  const used = new Set<string>();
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
          if (
            stop.problem === undefined &&
            stop.parts === undefined &&
            stop.code.split('\n').length > PARTS_FROM
          ) {
            findings.push({
              level: 'note',
              where: lesson.file,
              message: `code tour stop ${stop.anchor} shows ${stop.code.split('\n').length} lines with no notes beside them (\`::part\`); run /drillme:update to add them.`,
            });
          }
          for (const part of stop.lost ?? []) {
            findings.push({
              level: 'warning',
              where: lesson.file,
              message: `code tour stop ${stop.anchor}: the part ${part} is not in its code (the code moved?); it is not shown. /drillme:update rewrites it.`,
            });
          }
        }
      } else if (
        block.kind === 'sequence' ||
        block.kind === 'states' ||
        block.kind === 'activity'
      ) {
        const where = `${block.kind} "${block.title}"`;
        for (const problem of block.problems) {
          findings.push({ level: 'error', where: lesson.file, message: `${where}: ${problem}` });
        }
        for (const scenario of block.scenarios) {
          if (scenario.problem !== undefined) {
            findings.push({
              level: 'error',
              where: lesson.file,
              message: `${where}, scenario "${scenario.title}": ${scenario.problem}`,
            });
          }
        }
        for (const part of [...block.nodes, ...block.edges]) {
          if (part.code?.problem !== undefined) {
            findings.push({
              level: 'error',
              where: lesson.file,
              message: `${where}, "${part.label || part.id}": ${part.code.anchor}: ${part.code.problem}`,
            });
          }
        }
        if (block.kind === 'sequence') {
          const entityOf = new Map(block.nodes.map((n) => [n.id, n.entity]));
          const unrelated = new Set<string>();
          for (const edge of block.edges) {
            const a = entityOf.get(edge.from);
            const b = entityOf.get(edge.to);
            if (a === undefined || b === undefined || a === b) continue;
            const related = [a, b].some((x) =>
              course.entities.get(x)?.relates.some((r) => r.to === (x === a ? b : a)),
            );
            if (!related) unrelated.add(`${a} and ${b}`);
          }
          for (const pair of unrelated) {
            findings.push({
              level: 'warning',
              where: lesson.file,
              message: `${where}: a message between ${pair}, which the map does not relate; add the relation to the map.`,
            });
          }
        }
      } else if (block.kind === 'stepper') {
        const where = `stepper "${block.title}"`;
        if (block.steps.length === 0) {
          findings.push({ level: 'error', where: lesson.file, message: `${where} has no step.` });
        }
        if (block.diagram.problem !== undefined) {
          findings.push({
            level: 'error',
            where: lesson.file,
            message: `${where}: ${block.diagram.problem}`,
          });
        }
        block.steps.forEach((step, index) => {
          if (step.problem !== undefined) {
            findings.push({
              level: 'error',
              where: lesson.file,
              message: `${where}, step ${index + 1}: ${step.problem}`,
            });
          }
          if (step.code?.problem !== undefined) {
            findings.push({
              level: 'error',
              where: lesson.file,
              message: `${where}, step ${index + 1}: ${step.code.anchor}: ${step.code.problem}`,
            });
          }
          const next = block.steps[index + 1];
          if (next !== undefined && next.at !== step.at) {
            const related = block.diagram.edges.some(
              (edge) =>
                (edge.from === step.at && edge.to === next.at) ||
                (edge.from === next.at && edge.to === step.at),
            );
            if (!related) {
              findings.push({
                level: 'warning',
                where: lesson.file,
                message: `${where}: no relation in the map between ${step.at} and ${next.at} (steps ${index + 1} and ${index + 2}); add one, or the token goes on a dashed line.`,
              });
            }
          }
        });
      } else if (
        block.kind === 'predict' ||
        block.kind === 'self-check' ||
        block.kind === 'find-in-code' ||
        block.kind === 'dialogue' ||
        block.kind === 'widget'
      ) {
        if (block.kind === 'widget' && block.widget !== '') used.add(block.widget);
        if (block.problem !== undefined) {
          findings.push({
            level: 'error',
            where: lesson.file,
            message: `${block.kind}: ${block.problem}`,
          });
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

  for (const widget of [...used].sort()) {
    for (const problem of await widgetProblems(course.folder, widget)) {
      if (problem.startsWith('No widget folder')) continue; // The lesson's own problem says so.
      findings.push({ level: 'error', where: `widgets/${widget}`, message: problem });
    }
  }
  let folders: string[] = [];
  try {
    folders = (await readdir(join(course.folder, 'widgets'), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    // No widgets.
  }
  for (const folder of folders.sort()) {
    if (!used.has(folder)) {
      findings.push({
        level: 'note',
        where: `widgets/${folder}`,
        message: 'no lesson shows this widget.',
      });
    }
  }

  for (const lesson of course.lessons.values()) {
    const drawable = [...lesson.body.matchAll(PLANNED)]
      .map((match) => match[1] ?? '')
      .filter((name) => DRAWN.has(name));
    if (drawable.length > 0) {
      findings.push({
        level: 'note',
        where: lesson.file,
        message: `planned forms the runtime now draws: ${[...new Set(drawable)].join(', ')}; rebuild them (run /drillme:init).`,
      });
    }
  }

  for (const track of course.tracks) {
    const first = track.groups[0]?.outcomes[0];
    if (first === undefined) continue;
    if (course.outcomes.get(first)?.orientation !== true) {
      findings.push({
        level: 'note',
        where: track.id,
        message:
          'it does not open with an orientation outcome (`kind: orientation`: the picture of the parts and how they relate); run /drillme:update to add one.',
      });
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
  const drift = await courseDrift(course);
  for (const lesson of drift.lessons) {
    const paths = drift.entities
      .filter((e) => lesson.entities.includes(e.id))
      .flatMap((e) => e.paths);
    findings.push({
      level: 'note',
      where: lesson.file,
      message: `the code it names changed since the build (${[...new Set(paths)].join(', ')}): run /drillme:update.`,
    });
  }
  let inbox: string[] = [];
  try {
    inbox = (await readdir(join(course.folder, 'inbox'))).filter((f) => f.endsWith('.md'));
  } catch {
    // No inbox.
  }
  if (inbox.length > 0) {
    findings.push({
      level: 'note',
      where: 'inbox/',
      message: `${inbox.length} note${inbox.length > 1 ? 's' : ''} from learners (misconceptions, lesson gaps) wait for the next plan or update.`,
    });
  }
  return findings;
}
