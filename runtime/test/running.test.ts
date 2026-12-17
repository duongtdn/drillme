import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { courseServers, servedFolder, stopCourseServers } from '../src/running.js';

describe('the course server, stopped wherever it was started', () => {
  it('reads the folder a drillme serve command line serves', () => {
    expect(servedFolder(['node', '/p/runtime/bin/drillme.js', 'serve'], '/proj')).toBe('/proj');
    expect(servedFolder(['node', '/x/.bin/drillme', 'serve', '--dir', 'a'], '/proj')).toBe(
      '/proj/a',
    );
    expect(servedFolder(['node', 'drillme.js', 'serve', '--port', '0', '--dir=/b'], '/proj')).toBe(
      '/b',
    );
    expect(servedFolder(['node', 'drillme.js', 'doctor'], '/proj')).toBeUndefined();
    expect(servedFolder(['vim', 'serve'], '/proj')).toBeUndefined();
    expect(servedFolder(['timeout', '20', 'node', 'drillme.js', 'serve'], '/proj')).toBeUndefined();
    expect(servedFolder(['node', '--enable-source-maps', 'drillme.js', 'serve'], '/p')).toBe('/p');
  });

  it("stops this course's server and leaves another course's alone", async () => {
    const one = mkdtempSync(join(tmpdir(), 'drillme-one-'));
    const two = mkdtempSync(join(tmpdir(), 'drillme-two-'));
    // Stand-ins with a drillme serve command line: they wait until stopped.
    const script = join(mkdtempSync(join(tmpdir(), 'drillme-bin-')), 'drillme.js');
    writeFileSync(script, 'setInterval(() => {}, 1000);\n');
    const start = (dir: string) =>
      spawn(process.execPath, [script, 'serve'], { cwd: dir, stdio: 'ignore' });
    const a = start(one);
    const b = start(two);
    try {
      await new Promise((done) => setTimeout(done, 300));
      expect(await courseServers(one)).toEqual([a.pid]);
      expect(await stopCourseServers(one)).toEqual([a.pid]);
      expect(await courseServers(one)).toEqual([]);
      expect(await courseServers(two)).toEqual([b.pid]);
    } finally {
      a.kill('SIGKILL');
      b.kill('SIGKILL');
    }
  });
});
