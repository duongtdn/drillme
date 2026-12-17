import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCourse } from '../src/authoring/check.js';
import { loadCourse } from '../src/course/load.js';
import { extractionMaterial, Harvest } from '../src/learner/harvest.js';
import { extractPrompt } from '../src/server/extract.js';
import { sampleProject } from './helpers.js';

/** A project with one answered Ask thread and one dialogue, kept on the machine. */
function withConversations(): string {
  const dir = sampleProject();
  const folder = join(dir, 'drillme/.learner/conversations');
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, 'abcdefabcdef.json'),
    JSON.stringify({
      id: 'abcdefabcdef',
      lesson: 'lesson.where-events-go',
      block: 'b2',
      state: 'answered',
      turns: [
        { role: 'learner', text: 'why are events lost on restrat?', at: '2026-12-16T01:00:00Z' },
        { role: 'agent', text: 'The store keeps them in a Map.', at: '2026-12-16T01:00:05Z' },
      ],
    }),
  );
  writeFileSync(
    join(folder, 'dialogue-outcome-trace-event.json'),
    JSON.stringify({
      id: 'outcome.trace-event',
      lesson: 'lesson.where-events-go',
      rev: 4,
      state: 'ended',
      threads: [],
      turns: [
        { role: 'agent', text: 'What happens on a restart?', at: '1' },
        { role: 'learner', text: 'The count is stored.', reply: 'answer', at: '2' },
        { role: 'agent', text: 'Look at Store.add.', at: '3' },
        { role: 'learner', text: '', reply: 'hint', at: '4' },
      ],
    }),
  );
  return dir;
}

describe('harvest', () => {
  it('finds the conversations not harvested yet, and gives what extracting one needs', async () => {
    const dir = withConversations();
    const course = await loadCourse(dir);
    const harvest = new Harvest(course.folder);
    const stale = await harvest.stale(course);
    expect(stale.map((c) => c.source).sort()).toEqual([
      'dialogue:outcome.trace-event',
      'thread:abcdefabcdef',
    ]);
    const thread = await extractionMaterial(course, 'thread:abcdefabcdef', course.folder);
    expect(thread).toContain('Learner: why are events lost on restrat?');
    expect(thread).toContain('- qna.why-in-memory: Why are events kept in memory only?');
    const dialogue = await extractionMaterial(
      course,
      'dialogue:outcome.trace-event',
      course.folder,
    );
    expect(dialogue).toContain('Misconception to probe: "the count is stored".');
    expect(dialogue).toContain('Learner: (asks for a hint)');
    const prompt = extractPrompt(thread);
    expect(prompt).toContain('never about the person');
    expect(prompt).toContain('channel tool `candidates`');
  });

  it('keeps an extraction, includes what is safe to send, keeps the learner’s edits', async () => {
    const dir = withConversations();
    const course = await loadCourse(dir);
    const harvest = new Harvest(course.folder);
    const qna = {
      kind: 'qna' as const,
      title: 'Why are events lost on a restart?',
      text: 'The store keeps them in memory.',
      refs: ['unit.store'],
      anchors: ['unit.store#Store.add'],
      check: { state: 'checked' as const, note: '', files: [{ path: 'src/store.ts' }] },
    };
    const mixUp = {
      kind: 'misconception' as const,
      title: 'The count survives a restart',
      text: 'A common mix-up: the count is stored. It is computed from events in memory.',
      refs: ['outcome.trace-event'],
      anchors: [],
    };
    const kept = await harvest.put(course, { source: 'thread:abcdefabcdef', candidates: [qna] });
    expect(kept.candidates[0]).toMatchObject({
      id: 'why-are-events-lost-on-a-restart',
      include: true,
    });
    await harvest.put(course, { source: 'dialogue:outcome.trace-event', candidates: [mixUp] });
    expect(await harvest.stale(course)).toEqual([]);

    const view = await harvest.view(course);
    const dialogue = view.sources.find((s) => s.source === 'dialogue:outcome.trace-event');
    expect(dialogue?.candidates[0]?.include).toBe(false);

    await harvest.edit('thread:abcdefabcdef', 'why-are-events-lost-on-a-restart', {
      text: 'Events live in a Map in memory; nothing writes them.',
    });
    const again = await harvest.put(course, {
      source: 'thread:abcdefabcdef',
      candidates: [{ ...qna, title: 'Another' }],
    });
    expect(again.candidates.map((c) => [c.title, c.edited])).toEqual([
      ['Why are events lost on a restart?', true],
      ['Another', false],
    ]);
  });

  it('puts a left-out candidate away for good: a new extraction does not bring it back', async () => {
    const dir = withConversations();
    const course = await loadCourse(dir);
    const harvest = new Harvest(course.folder);
    const note = (title: string) => ({
      kind: 'misconception' as const,
      title,
      text: 'A common mix-up.',
      refs: ['outcome.trace-event'],
      anchors: [],
    });
    const source = 'dialogue:outcome.trace-event';
    await harvest.put(course, {
      source,
      candidates: [note('First mix-up'), note('Second mix-up')],
    });

    // Dismissing leaves it out, and a sent one cannot be dismissed.
    await harvest.edit(source, 'first-mix-up', { include: true });
    await harvest.edit(source, 'first-mix-up', { dismissed: true });
    let kept = (await harvest.view(course)).sources.find((s) => s.source === source);
    expect(kept?.candidates.find((c) => c.id === 'first-mix-up')).toMatchObject({
      dismissed: true,
      include: false,
    });
    // A dismissed candidate cannot be brought into a send by including it.
    await harvest.edit(source, 'first-mix-up', { include: true });
    expect((await harvest.send(course)).written).toEqual([]);

    // A new extraction keeps it dismissed and does not duplicate it.
    await harvest.put(course, { source, candidates: [note('First mix-up'), note('Third mix-up')] });
    kept = (await harvest.view(course)).sources.find((s) => s.source === source);
    expect(kept?.candidates.map((c) => [c.title, c.dismissed === true])).toEqual([
      ['First mix-up', true],
      ['Third mix-up', false],
    ]);

    // Bringing it back makes it a left-out candidate again.
    await harvest.edit(source, 'first-mix-up', { dismissed: false });
    kept = (await harvest.view(course)).sources.find((s) => s.source === source);
    expect(kept?.candidates[0]?.dismissed).toBeUndefined();

    // Dismissing all left out, of one lesson, spares the included and the sent.
    await harvest.edit(source, 'third-mix-up', { include: true });
    expect(await harvest.dismissLeftOut(course, 'lesson.other')).toBe(0);
    expect(await harvest.dismissLeftOut(course, 'lesson.where-events-go')).toBe(1);
    await harvest.send(course);
    expect(await harvest.dismissLeftOut(course)).toBe(0);
    kept = (await harvest.view(course)).sources.find((s) => s.source === source);
    expect(
      kept?.candidates.map((c) => [c.id, c.dismissed === true, c.sentTo !== undefined]),
    ).toEqual([
      ['first-mix-up', true, false],
      ['third-mix-up', false, true],
    ]);
  });

  it('sends the included ones into the course, a duplicate merged, notes into the inbox', async () => {
    const dir = withConversations();
    const course = await loadCourse(dir);
    const harvest = new Harvest(course.folder);
    await harvest.put(course, {
      source: 'thread:abcdefabcdef',
      candidates: [
        {
          kind: 'qna',
          title: 'Why does a restart lose events?',
          text: 'Merged: the store keeps a `Map` in memory and writes nothing.',
          refs: ['unit.store'],
          anchors: ['unit.store#Store.add'],
          check: { state: 'checked', note: '', files: [] },
          merge: 'qna.why-in-memory',
        },
        {
          kind: 'gap',
          title: 'How GET /count gets its number',
          text: 'The lesson does not show `Store.count`.',
          refs: ['lesson.where-events-go'],
          anchors: [],
        },
      ],
    });
    const { written, message } = await harvest.send(course);
    expect(written).toEqual([
      'drillme/qna/why-in-memory.md',
      'drillme/inbox/how-get-count-gets-its-number.md',
    ]);
    expect(message).toBe("drillme: 1 QnA, 1 lesson gap from a learner's questions");
    expect(readFileSync(join(dir, written[1] as string), 'utf8')).toContain('kind: "gap"');

    const after = await loadCourse(dir);
    expect(after.problems).toEqual([]);
    const merged = after.qna.find((q) => q.id === 'qna.why-in-memory');
    expect(merged?.question).toBe('Why are events kept in memory only?');
    expect(merged?.body).toContain('Merged:');
    expect((await harvest.send(after)).written).toEqual([]);
    expect(await checkCourse(after)).toContainEqual(
      expect.objectContaining({ where: 'inbox/', message: expect.stringContaining('1 note') }),
    );
  });
});
