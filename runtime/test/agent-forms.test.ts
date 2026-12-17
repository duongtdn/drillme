import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderLesson } from '../src/course/lesson.js';
import { loadCourse } from '../src/course/load.js';
import { firstPrompt } from '../src/server/ask.js';
import { dialoguePrompt } from '../src/server/dialogue.js';
import { sampleProject } from './helpers.js';

describe('find-in-code and dialogue in a lesson', async () => {
  const course = await loadCourse(sampleProject());
  const lesson = course.lessons.get('lesson.where-events-go');
  if (lesson === undefined) throw new Error('no lesson');
  const view = await renderLesson(course, lesson);

  it('reads a find-in-code: the place, kept for "Show me", and the task for the agent', () => {
    const find = view.blocks.find((b) => b.kind === 'find-in-code');
    if (find?.kind !== 'find-in-code') throw new Error('no find-in-code');
    expect(find.titleHtml).toBe("Where is an event's name checked?");
    expect(find.answer).toMatchObject({ path: 'src/server.ts', startLine: 6 });
    expect(find.text).toContain('The place it asks for: tally/src/server.ts, lines 6-13');
    expect(find.refs).toEqual(['unit.server']);
    expect(find.problem).toBeUndefined();
  });

  it("reads the way into an outcome's dialogue", () => {
    const talk = view.blocks.find((b) => b.kind === 'dialogue');
    expect(talk).toMatchObject({
      kind: 'dialogue',
      outcome: 'outcome.trace-event',
      outcomeTitle: 'Trace an event from the request to the count',
      title: 'Talk it through',
    });
    expect(talk).not.toHaveProperty('problem');
  });
});

describe('what a dialogue or a find-in-code lacks', async () => {
  const dir = sampleProject();
  writeFileSync(
    join(dir, 'drillme/lessons/lacks.md'),
    [
      '---',
      'id: lesson.lacks',
      'title: Lacks',
      'outcomes: []',
      '---',
      '',
      ':::dialogue{outcome=outcome.nope}',
      ':::',
      '',
      ':::dialogue{outcome=outcome.add-metric}',
      ':::',
      '',
      ':::find-in-code[Where?]',
      ':::',
      '',
    ].join('\n'),
  );
  const course = await loadCourse(dir);
  const lesson = course.lessons.get('lesson.lacks');
  if (lesson === undefined) throw new Error('no lesson');
  const view = await renderLesson(course, lesson);

  it('says so on the block', () => {
    expect(view.blocks[0]).toMatchObject({
      problem: expect.stringContaining('No outcome outcome.nope'),
    });
    expect(view.blocks[1]).toMatchObject({
      problem: expect.stringContaining('has no `## Evidence`'),
    });
    expect(view.blocks[2]).toMatchObject({ problem: expect.stringContaining('names no place') });
  });
});

describe('the prompts of the forms the agent judges or leads', async () => {
  const course = await loadCourse(sampleProject());
  const args = { outcome: 'outcome.trace-event', lesson: 'lesson.where-events-go' };

  it('asks to judge a place, with the place asked for and the place given', () => {
    const prompt = firstPrompt(
      course,
      {
        thread: 'abc123abc123',
        lesson: 'lesson.where-events-go',
        block: 'b9',
        question: 'src/server.ts:8',
      },
      'The task: Where is a name checked?\nThe place it asks for: tally/src/server.ts, lines 6-13.',
      [],
      'find',
    );
    expect(prompt).toContain('Use the skill `find-in-code`');
    expect(prompt).toContain('never tell the learner the place');
    expect(prompt).toContain('tally/src/server.ts, lines 6-13');
    expect(prompt).toContain('"""\nsrc/server.ts:8\n"""');
    expect(prompt).toContain('`verdict`');
  });

  it('starts a dialogue on the outcome and its understanding target', () => {
    const prompt = dialoguePrompt(course, args);
    expect(prompt).toContain('Use the skill `dialogue`');
    expect(prompt).toContain('Dialogue: outcome.trace-event');
    expect(prompt).toContain('Misconception to probe: "the count is stored".');
    expect(prompt).toContain('(lesson.where-events-go, drillme/lessons/where-events-go.md)');
    expect(prompt).not.toContain('so far');
    expect(prompt).toContain('Ask only about what these lessons teach');
  });

  it('tells the dialogue which lessons the learner has not read yet', () => {
    const outcome = course.outcomes.get('outcome.trace-event');
    if (outcome === undefined) throw new Error('no outcome');
    const lessons = outcome.lessons;
    outcome.lessons = ['lesson.where-events-go', 'lesson.later'];
    try {
      const prompt = dialoguePrompt(course, args);
      expect(prompt).toContain('- lesson.later (lesson.later) — not read yet');
      expect(prompt).not.toContain('where-events-go.md) — not read yet');
    } finally {
      outcome.lessons = lessons;
    }
  });

  it('goes on with a dialogue where it stopped, the last reply apart', () => {
    const prompt = dialoguePrompt(course, args, {
      id: 'outcome.trace-event',
      lesson: 'lesson.where-events-go',
      rev: 3,
      state: 'thinking',
      threads: [{ point: 'events live in memory', state: 'touched' }],
      turns: [
        { role: 'agent', text: 'Where does the event go?', at: '1' },
        { role: 'learner', text: 'To the store.', reply: 'answer', at: '2' },
        { role: 'agent', text: 'And on a restart?', at: '3' },
        { role: 'learner', text: '', reply: 'hint', at: '4' },
      ],
    });
    expect(prompt).toContain(
      'You: Where does the event go?\n\nLearner: To the store.\n\nYou: And on a restart?',
    );
    expect(prompt).toContain('- events live in memory (touched)');
    expect(prompt).toContain('reply to your last turn:\n"""\n(asks for a hint)\n"""');
  });
});
