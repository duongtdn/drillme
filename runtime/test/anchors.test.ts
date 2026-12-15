import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { locate, resolveAnchor } from '../src/course/anchors.js';
import { loadCourse } from '../src/course/load.js';
import { headOf, sampleProject } from './helpers.js';

const lines = (text: string) => text.split('\n');

describe('locate', () => {
  it('finds a method inside its class, to its closing brace', () => {
    const code = lines('class A {\n  f() {\n    return 1;\n  }\n  g() {\n    return {};\n  }\n}');
    expect(locate(code, { path: 'a.ts', symbol: 'A.g' })).toEqual({ start: 5, end: 7 });
  });

  it('finds a Python function by its indentation', () => {
    const code = lines('import x\n\n\ndef f(a):\n    b = a\n\n    return b\n\n\nprint(1)');
    expect(locate(code, { path: 'a.py', symbol: 'f' })).toEqual({ start: 4, end: 7 });
  });

  it('finds a heading whose name has a dot, whole', () => {
    const doc = lines('# Skill\n\n## Step 3.5 — Check\nDo it.\n\n## Step 4\nNext.');
    expect(locate(doc, { path: 'a.md', symbol: 'Step 3.5 — Check' })).toEqual({ start: 3, end: 5 });
  });

  it('finds a Markdown section, to the next heading of its level', () => {
    const code = lines('# T\n## Setup\ntext\n### Sub\nmore\n## Next\n');
    expect(locate(code, { path: 'a.md', symbol: 'Setup' })).toEqual({ start: 2, end: 5 });
  });

  it('finds a marker and its paragraph', () => {
    const code = lines('a\n// the marker here\nb\nc\n\nd');
    expect(locate(code, { path: 'a.ts', marker: 'the marker' })).toEqual({ start: 2, end: 4 });
  });

  it('tells a symbol that is not there', () => {
    expect(locate(lines('const a = 1;'), { path: 'a.ts', symbol: 'b' })).toBeUndefined();
  });
});

describe('resolveAnchor', () => {
  it('reads the code live, with the commit of HEAD', async () => {
    const dir = sampleProject();
    const course = await loadCourse(dir);
    const code = await resolveAnchor(course, { path: 'src/store.ts', symbol: 'Store.add' });
    expect(code).toMatchObject({
      source: 'live',
      start: 10,
      commit: headOf(dir),
      truncated: false,
    });
    expect(code.lines[0]).toContain('add(event: Event): void {');
    expect(code.lines.at(-1)).toBe('  }');
  });

  it('falls back to the build’s commit when the code moved, and says so', async () => {
    const dir = sampleProject();
    const sha = headOf(dir);
    writeFileSync(join(dir, 'src/store.ts'), 'export class Renamed {}\n');
    const course = await loadCourse(dir);
    const code = await resolveAnchor(course, { path: 'src/store.ts', symbol: 'Store.add', sha });
    expect(code).toMatchObject({ source: 'built', commit: sha });
    await expect(
      resolveAnchor(course, { path: 'src/store.ts', symbol: 'Store.add' }),
    ).rejects.toThrow('Store.add is no longer found in tally/src/store.ts.');
  });

  it('refuses a path that leaves the repository', async () => {
    const course = await loadCourse(sampleProject());
    await expect(resolveAnchor(course, { path: '../../etc/passwd' })).rejects.toThrow(
      'leaves its repository',
    );
  });
});
