import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCourse } from '../src/authoring/check.js';
import { renderLesson } from '../src/course/lesson.js';
import { loadCourse } from '../src/course/load.js';
import type { BehaviourBlock } from '../src/shared/types.js';
import { sampleProject } from './helpers.js';

async function diagrams(extra: string) {
  const dir = sampleProject();
  const file = join(dir, 'drillme/lessons/where-events-go.md');
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n${extra}`);
  const course = await loadCourse(dir);
  const lesson = course.lessons.get('lesson.where-events-go');
  if (lesson === undefined) throw new Error('no lesson');
  const blocks = (await renderLesson(course, lesson)).blocks.filter(
    (b): b is BehaviourBlock =>
      b.kind === 'sequence' || b.kind === 'states' || b.kind === 'activity',
  );
  return { blocks, findings: await checkCourse(course) };
}

describe('behaviour diagrams', () => {
  it('reads a sequence: participants, messages by scenario, notes and code', async () => {
    const { blocks, findings } = await diagrams(`
:::sequence[One request]
::participant[A client]{id=client}
::scenario[Usual path]
A client records an event.
::msg[POST /events]{from=client to=unit.server anchor=unit.server#handle}
The only entry point.
::msg[add]{from=unit.server to=unit.store}
::reply[1]{from=unit.server to=client}
::scenario[No name]
::msg[POST /events]{from=client to=unit.server}
::reply[throws]{from=unit.server to=client}
:::
`);
    const sequence = blocks[0];
    expect(sequence?.kind).toBe('sequence');
    expect(sequence?.problems).toEqual([]);
    expect(sequence?.nodes.map((n) => [n.id, n.label, n.entity])).toEqual([
      ['client', 'A client', undefined],
      ['unit.server', 'The server', 'unit.server'],
      ['unit.store', 'The store', 'unit.store'],
    ]);
    expect(sequence?.scenarios.map((s) => [s.title, s.steps.length, s.start])).toEqual([
      ['Usual path', 3, 'client'],
      ['No name', 2, 'client'],
    ]);
    expect(sequence?.scenarios[0]?.noteHtml).toBe('<p>A client records an event.</p>');
    const first = sequence?.edges[0];
    expect(first).toMatchObject({ label: 'POST /events', style: 'call' });
    expect(first?.noteHtml).toBe('<p>The only entry point.</p>');
    expect(first?.code?.path).toBe('src/server.ts');
    expect(sequence?.edges.find((e) => e.label === '1')?.style).toBe('reply');
    expect(findings.filter((f) => f.message.startsWith('sequence'))).toEqual([]);
  });

  it('walks the scenarios of a state diagram by its transitions, and says when it cannot', async () => {
    const { blocks, findings } = await diagrams(`
:::states[A list]
::state[No list]{id=none}
::state[Listed]{id=listed}
::go[first add]{from=none to=listed}
::go[add]{from=listed to=listed}
::scenario[Usual]{path="none listed listed"}
::scenario[Wrong]{path="listed none"}
:::
`);
    const states = blocks[0];
    expect(states?.scenarios[0]?.steps).toEqual(['e1', 'e2']);
    expect(states?.scenarios[0]?.start).toBe('none');
    expect(states?.scenarios[1]?.problem).toBe('No transition from listed to none.');
    const loop = states?.edges.find((e) => e.from === e.to);
    expect(loop?.points.length).toBe(4);
    expect(
      findings.some((f) => f.level === 'error' && f.message.includes('scenario "Wrong"')),
    ).toBe(true);
  });

  it('reads an activity, and reports what does not hold', async () => {
    const { blocks, findings } = await diagrams(`
:::activity[Handle]
::start{id=begin}
::decide[Has a name?]{id=named}
::do[Throw]{id=throw}
::flow{from=begin to=named}
::flow[no]{from=named to=throw}
::flow[yes]{from=named to=nowhere}
::do{id=unit.nothing}
::scenario[No name]{path="begin named throw"}
:::

:::states[Empty]
:::
`);
    const [activity, empty] = blocks;
    expect(activity?.nodes.map((n) => n.shape)).toEqual(['start', 'decision', 'action', 'action']);
    expect(activity?.scenarios[0]?.steps.length).toBe(2);
    expect(activity?.problems).toEqual([
      'Not in the map: unit.nothing.',
      '"yes" goes to nowhere, which is not declared.',
    ]);
    expect(empty?.problems).toEqual([
      'It draws nothing.',
      'It has no scenario: ::scenario[…]{path="a b c"}.',
    ]);
    const errors = findings.filter((f) => f.level === 'error').map((f) => f.message);
    expect(errors.some((m) => m.includes('activity "Handle": Not in the map'))).toBe(true);
    expect(errors.some((m) => m.includes('states "Empty": It draws nothing.'))).toBe(true);
  });

  it('warns of a message between entities the map does not relate', async () => {
    const { findings } = await diagrams(`
:::sequence[Odd]
::msg[ask]{from=unit.report to=unit.server}
:::
`);
    expect(
      findings.some(
        (f) => f.level === 'warning' && f.message.includes('unit.report and unit.server'),
      ),
    ).toBe(true);
  });
});
