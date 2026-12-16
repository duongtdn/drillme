import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCourse } from '../src/authoring/check.js';
import { courseCommand } from '../src/authoring/cli.js';
import { ignorePrivate } from '../src/authoring/ignore.js';
import { sizeProject, splitUnits } from '../src/authoring/size.js';
import {
  approve,
  compareParts,
  layerParts,
  outcomeParts,
  readRawState,
  startState,
} from '../src/authoring/state.js';
import { renderMarkdown } from '../src/course/lesson.js';
import { loadCourse } from '../src/course/load.js';
import { headOf, sampleProject } from './helpers.js';

const quiet = async (run: () => Promise<number>) => {
  const log = console.log;
  console.log = () => {};
  try {
    return await run();
  } finally {
    console.log = log;
  }
};

describe('outcomeParts', () => {
  it('splits an outcome file into the outcome, its evidence and its activities', () => {
    const text =
      '---\nid: o\n---\n\nWhy it matters.\n\n## Evidence\n- a\n\n## Activities\n- b\n\n## Notes\nmore';
    const parts = outcomeParts(text);
    expect(parts.outcome).toBe('---\nid: o\n---\n\nWhy it matters.\n\n## Notes\nmore');
    expect(parts.evidence).toBe('## Evidence\n- a');
    expect(parts.activities).toBe('## Activities\n- b');
  });
});

describe('layers and approvals', () => {
  it('names the parts of an approved layer edited since', async () => {
    const dir = sampleProject();
    const approved = await approve(dir, 'evidence', 'maintainer');
    expect(Object.keys(approved.files)).toEqual(['plan/outcomes/trace-event.md#evidence']);
    const file = join(dir, 'drillme/plan/outcomes/trace-event.md');
    // Editing the activities leaves the evidence as approved.
    appendFileSync(file, '- One more activity.\n');
    expect(compareParts(approved.files, await layerParts(dir, 'evidence'))).toEqual([]);
    writeFileSync(file, readFileSync(file, 'utf8').replace('lost on restart', 'gone on restart'));
    expect(compareParts(approved.files, await layerParts(dir, 'evidence'))).toEqual([
      { part: 'plan/outcomes/trace-event.md#evidence', change: 'edited' },
    ]);
  });

  it('records an approval in state.json, and status shows the edit', async () => {
    const dir = sampleProject();
    await quiet(() => courseCommand(['stage', 'map', 'approved', '--dir', dir]));
    const state = await readRawState(dir);
    expect(state.stages?.map?.state).toBe('approved');
    expect(state.stages?.map?.approved?.by).toBe('maintainer');
    expect(state.stages?.outcomes?.state).toBe('pending');
    writeFileSync(join(dir, 'drillme/map/units/new.md'), '---\nid: unit.new\nkind: unit\n---\n');
    const lines: string[] = [];
    const log = console.log;
    console.log = (line: string) => lines.push(line);
    try {
      await courseCommand(['status', '--json', '--dir', dir]);
    } finally {
      console.log = log;
    }
    const report = JSON.parse(lines.join('\n'));
    expect(report.stages.map.changed).toEqual([{ part: 'map/units/new.md', change: 'added' }]);
    expect(report.next).toBe('outcomes');
    expect(report.lessons).toEqual({ listed: 2, written: 1, missing: ['lesson.reports'] });
  });

  it('approves one outcome’s lessons in the build', async () => {
    const dir = sampleProject();
    expect(
      await quiet(() =>
        courseCommand([
          'stage',
          'build',
          'approved',
          '--outcome',
          'outcome.trace-event',
          '--dir',
          dir,
        ]),
      ),
    ).toBe(0);
    const state = await readRawState(dir);
    expect(
      Object.keys(state.stages?.build?.outcomes?.['outcome.trace-event']?.files ?? {}),
    ).toEqual(['lessons/where-events-go.md']);
  });

  it('starts a state with the repository and its commit', async () => {
    const dir = sampleProject();
    const state = await startState(dir, 'solo');
    expect(state.mode).toBe('solo');
    expect(state.repos).toEqual([{ name: dir.split('/').pop(), path: '.', sha: headOf(dir) }]);
    expect(state.stages?.build?.state).toBe('pending');
  });
});

describe('size', () => {
  it('measures a repository by module', async () => {
    const size = await sizeProject(sampleProject());
    expect(size.repos).toHaveLength(1);
    const [repo] = size.repos;
    expect(repo?.languages.TypeScript).toBeGreaterThan(0);
    expect(repo?.languages.Python).toBeGreaterThan(0);
    expect(repo?.modules.map((m) => m.path).sort()).toEqual(['.', 'scripts', 'src']);
    expect(repo?.docs).toContain('README.md');
    expect(size.units).toHaveLength(1);
  });

  it('splits a heavy repository by folder and groups light ones, eight units at most', () => {
    const files = (prefix: string, count: number, weight: number) =>
      Array.from({ length: count }, (_, i) => ({ path: `${prefix}/f${i}.ts`, weight }));
    const mono = {
      path: 'mono',
      weighed: Array.from({ length: 12 }, (_, i) => files(`mono/packages/p${i}`, 10, 700)).flat(),
    };
    const units = splitUnits([
      mono,
      { path: 'a', weighed: files('a', 3, 100) },
      { path: 'b', weighed: files('b', 4, 100) },
      { path: 'c', weighed: files('c', 9, 1000) },
    ]);
    expect(units.length).toBeLessThanOrEqual(8);
    const paths = units.flatMap((unit) => unit.paths);
    expect(paths).toEqual(expect.arrayContaining(['a', 'b', 'c', 'mono/packages/p0']));
    expect(units.find((unit) => unit.paths.includes('a'))?.paths).toContain('b');
  });
});

describe('check', () => {
  it('finds nothing wrong in the sample course but the lesson still to write', async () => {
    const findings = await checkCourse(await loadCourse(sampleProject()));
    expect(findings.filter((f) => f.level !== 'note')).toEqual([]);
    expect(findings).toContainEqual(
      expect.objectContaining({
        level: 'note',
        where: 'outcome.add-metric',
        message: 'to write: lesson.reports',
      }),
    );
  });

  it('lists planned forms the runtime now draws, and a step with no relation', async () => {
    const dir = sampleProject();
    const file = join(dir, 'drillme/lessons/where-events-go.md');
    writeFileSync(
      file,
      `${readFileSync(file, 'utf8')}
<!-- planned: :::stepper{flow=flow.record-event}; written as prose until the runtime draws it -->

:::stepper[Skipping the server]
::step{at=flow.record-event}
Start.
::step{at=unit.store}
Straight to the store.
:::
`,
    );
    const findings = await checkCourse(await loadCourse(dir));
    expect(findings).toContainEqual(
      expect.objectContaining({
        level: 'note',
        where: 'lessons/where-events-go.md',
        message: expect.stringContaining('planned forms the runtime now draws: stepper'),
      }),
    );
    expect(findings).toContainEqual(
      expect.objectContaining({
        level: 'warning',
        message: expect.stringContaining(
          'no relation in the map between flow.record-event and unit.store',
        ),
      }),
    );
  });

  it('reports a broken anchor, an unknown reference and a diagram of nothing', async () => {
    const dir = sampleProject();
    const store = join(dir, 'drillme/map/units/store.md');
    writeFileSync(
      store,
      readFileSync(store, 'utf8').replace('symbol: Store.add', 'symbol: Store.addAll'),
    );
    writeFileSync(
      join(dir, 'drillme/lessons/bad.md'),
      '---\nid: lesson.bad\ntitle: Bad\noutcomes: []\n---\n\nSee :ref[x]{to=unit.nowhere}.\n\n:::diagram[Nothing]{ids="unit.gone"}\n:::\n',
    );
    const messages = (await checkCourse(await loadCourse(dir)))
      .filter((f) => f.level === 'error')
      .map((f) => f.message);
    expect(messages.some((m) => m.includes('addAll'))).toBe(true);
    expect(messages).toContain(':ref to unit.nowhere, which does not exist.');
    expect(messages.some((m) => m.startsWith('diagram "Nothing"'))).toBe(true);
  });
});

describe('ignore', () => {
  const repo = () => {
    const dir = mkdtempSync(join(tmpdir(), 'drillme-ignore-'));
    execFileSync('git', ['init', '-q'], { cwd: dir });
    return dir;
  };

  it('writes .gitignore in team mode, once', async () => {
    const dir = repo();
    const first = await ignorePrivate(dir, 'team');
    expect(first.wrote?.file).toBe('.gitignore');
    expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toContain(
      '/drillme/.learner/\n/drillme/.work/\n',
    );
    const second = await ignorePrivate(dir, 'team');
    expect(second.wrote).toBeUndefined();
    expect(second.already).toEqual(['drillme/.learner/', 'drillme/.work/']);
    rmSync(dir, { recursive: true });
  });

  it('writes .git/info/exclude in solo mode and leaves .gitignore alone', async () => {
    const dir = repo();
    const result = await ignorePrivate(dir, 'solo');
    expect(result.wrote?.file).toBe('.git/info/exclude');
    expect(() => readFileSync(join(dir, '.gitignore'))).toThrow();
    rmSync(dir, { recursive: true });
  });

  it('says when a whitelist ignores the course itself', async () => {
    const dir = repo();
    writeFileSync(join(dir, '.gitignore'), '/*\n!/src/\n');
    const result = await ignorePrivate(dir, 'team');
    expect(result.courseIgnored).toContain('.gitignore');
    rmSync(dir, { recursive: true });
  });
});

describe(':inferred', () => {
  it('marks a claim about intent with its evidence', () => {
    expect(
      renderMarkdown(
        'tally :inferred[is for short runs]{from="README: a counter for short runs"}.',
      ),
    ).toBe(
      '<p>tally <span class="inferred" data-from="README: a counter for short runs" title="Inferred, not confirmed by a maintainer. From: README: a counter for short runs">is for short runs</span>.</p>',
    );
  });
});
