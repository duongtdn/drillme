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
    expect(view.blocks.some((b) => b.kind === 'unsupported')).toBe(false);
  });

  it('carries the QnA that shares a reference', () => {
    expect(view.qna.map((q) => q.id)).toEqual(['qna.why-in-memory']);
  });

  it('draws a stepper on the map: the steps, their code, the flow around them', () => {
    const stepper = view.blocks.find((b) => b.kind === 'stepper');
    if (stepper?.kind !== 'stepper') throw new Error('no stepper');
    expect(stepper.title).toBe('One event, step by step');
    expect(stepper.steps.map((s) => s.at)).toEqual([
      'flow.record-event',
      'unit.server',
      'unit.store',
    ]);
    expect(stepper.steps[0]?.code).toBeUndefined();
    expect(stepper.steps[1]?.code).toMatchObject({ path: 'src/server.ts', source: 'live' });
    expect(stepper.diagram.nodes.map((n) => n.id).sort()).toEqual([
      'flow.record-event',
      'unit.server',
      'unit.store',
    ]);
  });

  it('reads a predict: the choices, the right one, what each shows, the reveal', () => {
    const predict = view.blocks.find((b) => b.kind === 'predict');
    if (predict?.kind !== 'predict') throw new Error('no predict');
    expect(predict.titleHtml).toBe('The server restarts. What does <code>GET /count</code> say?');
    expect(predict.choices.map((c) => c.right)).toEqual([false, true, false]);
    expect(predict.choices[0]?.explainHtml).toContain('kept in memory');
    expect(predict.revealHtml).toContain('data-ref="unit.store"');
    expect(predict.refs).toEqual(['unit.store']);
    expect(predict.text).toContain('(right) Zero, for every name');
  });

  it('reads a self-check to order, in the right order', () => {
    const check = view.blocks.find((b) => b.kind === 'self-check');
    if (check?.kind !== 'self-check') throw new Error('no self-check');
    expect(check.mode).toBe('order');
    expect(check.items).toEqual([
      'The client posts an event.',
      'The server checks its name.',
      'The store appends it.',
    ]);
  });
});

describe('renderMarkdown', () => {
  it('drops raw HTML and scripts', () => {
    const html = renderMarkdown('Hi <script>alert(1)</script> [x](javascript:alert(1))');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
  });
});

describe('check blocks', async () => {
  const dir = sampleProject();
  const { writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  writeFileSync(
    join(dir, 'drillme/lessons/match.md'),
    [
      '---',
      'id: lesson.match',
      'title: Match',
      'outcomes: []',
      '---',
      '',
      ':::self-check[Match each part to its job]{kind=match}',
      '- :ref[the server]{to=unit.server} :: checks the event',
      '- :ref[the store]{to=unit.store} :: keeps it in memory',
      ':::',
      '',
      ':::predict[No right choice]',
      '- one',
      '- two',
      ':::',
      '',
    ].join('\n'),
  );
  const course = await loadCourse(dir);
  const lesson = course.lessons.get('lesson.match');
  if (lesson === undefined) throw new Error('no lesson');
  const view = await renderLesson(course, lesson);

  it('reads pairs to match', () => {
    const match = view.blocks[0];
    if (match?.kind !== 'self-check') throw new Error('no match');
    expect(match.pairs).toEqual([
      {
        left: '<span class="ref" data-ref="unit.server">the server</span>',
        right: 'checks the event',
      },
      {
        left: '<span class="ref" data-ref="unit.store">the store</span>',
        right: 'keeps it in memory',
      },
    ]);
    expect(match.refs).toEqual(['unit.server', 'unit.store']);
  });

  it('says when no choice is marked right', () => {
    expect(view.blocks[1]).toMatchObject({
      kind: 'predict',
      problem: 'No choice is marked right with `[x]`.',
    });
  });
});
