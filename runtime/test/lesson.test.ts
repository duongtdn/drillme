import { describe, expect, it } from 'vitest';
import { renderLesson, renderMarkdown } from '../src/course/lesson.js';
import { loadCourse } from '../src/course/load.js';
import { sampleProject } from './helpers.js';

describe('renderLesson', async () => {
  const course = await loadCourse(sampleProject());
  const lesson = course.lessons.get('lesson.where-events-go');
  if (lesson === undefined) throw new Error('no lesson');
  const view = await renderLesson(course, lesson);

  it('gives prose blocks with the map entities they name', () => {
    const first = view.blocks[0];
    expect(first).toMatchObject({ kind: 'prose', id: 'b1', refs: ['unit.server', 'unit.store'] });
    expect(first?.kind === 'prose' && first.html).toContain(
      '<span class="ref" data-ref="unit.server">the server</span>',
    );
  });

  it('lays out a diagram from the map’s relations', () => {
    const diagram = view.blocks.find((b) => b.kind === 'diagram');
    expect(diagram).toMatchObject({ title: 'Who talks to whom' });
    if (diagram?.kind !== 'diagram') throw new Error('no diagram');
    expect(diagram.nodes.map((n) => n.id).sort()).toEqual([
      'flow.record-event',
      'unit.report',
      'unit.server',
      'unit.store',
    ]);
    expect(diagram.edges).toHaveLength(3);
    expect(diagram.width).toBeGreaterThan(0);
  });

  it('reads a code tour’s stops live, each with its note', () => {
    const tour = view.blocks.find((b) => b.kind === 'code-tour');
    if (tour?.kind !== 'code-tour') throw new Error('no tour');
    expect(tour.title).toBe('From the request to memory');
    expect(tour.stops.map((s) => [s.path, s.startLine, s.source])).toEqual([
      ['src/server.ts', 6, 'live'],
      ['src/store.ts', 10, 'live'],
    ]);
    expect(tour.stops[1]?.noteHtml).toContain('<strong>Nothing is saved</strong>');
    expect(tour.stops[0]?.html).toContain('--shiki-dark');
  });

  it('marks a primitive this runtime does not draw yet', () => {
    expect(view.blocks.at(-1)).toMatchObject({ kind: 'unsupported', name: 'predict' });
  });

  it('carries the QnA that shares a reference', () => {
    expect(view.qna.map((q) => q.id)).toEqual(['qna.why-in-memory']);
  });
});

describe('renderMarkdown', () => {
  it('drops raw HTML and scripts', () => {
    const html = renderMarkdown('Hi <script>alert(1)</script> [x](javascript:alert(1))');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
  });
});
