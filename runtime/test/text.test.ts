import { describe, expect, it } from 'vitest';
import { linesWidth, textWidth, wrapText } from '../src/course/text.js';

describe('label text', () => {
  it('measures wide letters wider than narrow ones', () => {
    expect(textWidth('MMMM', 13)).toBeGreaterThan(textWidth('iiii', 13) * 2);
    expect(textWidth('abc', 14, true)).toBeGreaterThan(textWidth('abc', 14));
  });

  it('breaks a label at spaces, each line within the width', () => {
    const lines = wrapText('The agent-facing listener on the loopback interface', 140, 13, true);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.join(' ')).toBe('The agent-facing listener on the loopback interface');
    expect(linesWidth(lines, 13, true)).toBeLessThanOrEqual(140);
  });

  it('cuts a word too long for a line, and keeps a short label whole', () => {
    const lines = wrapText('createCockpitServerWithEverythingInside', 100, 13);
    expect(lines.join('')).toBe('createCockpitServerWithEverythingInside');
    expect(linesWidth(lines, 13)).toBeLessThanOrEqual(100);
    expect(wrapText('The store', 200, 13)).toEqual(['The store']);
  });
});
