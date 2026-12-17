import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * A card that can be expanded to fill the window: the same card, its state
 * kept (the step, the scenario), drawn larger. Esc or the button closes it.
 * Gives the class for the card, its button, and whether it is expanded.
 */
export function useExpand(what: string): {
  expanded: boolean;
  cls: string;
  button: JSX.Element;
  ref: { current: HTMLElement | null };
} {
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<HTMLElement | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!expanded) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setExpanded(false);
      }
    };
    document.addEventListener('keydown', key);
    document.body.classList.add('has-expanded');
    ref.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', key);
      document.body.classList.remove('has-expanded');
      // Back in the lesson, where it was.
      ref.current?.scrollIntoView({ block: 'nearest' });
      opener.current?.focus({ preventScroll: true });
    };
  }, [expanded]);

  const button = (
    <button
      type="button"
      ref={opener}
      class="expand-btn"
      aria-pressed={expanded}
      aria-label={expanded ? `Close the expanded ${what}` : `Expand the ${what}`}
      title={expanded ? 'Close (Esc)' : 'Expand'}
      onClick={() => setExpanded(!expanded)}
    >
      {expanded ? (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9" />
        </svg>
      )}
    </button>
  );
  return { expanded, cls: expanded ? ' expandable expanded' : ' expandable', button, ref };
}

/**
 * While a card is expanded, the arrow keys step it and the space bar plays
 * it (not while a button, a field or a link has the key).
 */
export function useStepKeys(
  on: boolean,
  keys: { back: () => void; next: () => void; play: () => void },
): void {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    if (!on) return;
    const key = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const at = event.target as Element | null;
      if (at?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (event.key === 'ArrowRight') latest.current.next();
      else if (event.key === 'ArrowLeft') latest.current.back();
      else if (event.key === ' ' && at?.closest('button, a') === null) latest.current.play();
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [on]);
}
