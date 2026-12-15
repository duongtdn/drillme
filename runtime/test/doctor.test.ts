import { describe, expect, it } from 'vitest';
import { tmuxAtLeast } from '../src/doctor.js';

describe('tmuxAtLeast', () => {
  it('compares versions with their letter', () => {
    expect(tmuxAtLeast('tmux 3.2a', '3.2a')).toBe(true);
    expect(tmuxAtLeast('tmux 3.2', '3.2a')).toBe(false);
    expect(tmuxAtLeast('tmux 3.6', '3.2a')).toBe(true);
    expect(tmuxAtLeast('tmux next-3.7', '3.2a')).toBe(true);
    expect(tmuxAtLeast('tmux 2.9', '3.2a')).toBe(false);
  });
});
