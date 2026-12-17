import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { html } from './blocks';
import { reducedMotion } from './forms';

/** How the rows glide: to make room while dragging, into place after a drop or a move. */
const GLIDE =
  'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 200ms ease, border-color 0.25s ease, background 0.25s ease';
/** The dragged row follows the pointer at once; only its lift fades in. */
const LIFT = 'box-shadow 150ms ease';
/** A press must move this far before it becomes a drag, so a click stays a click. */
const SLOP = 4;
/** Near the window's top or bottom edge, a drag scrolls the page. */
const EDGE = 56;

interface Slot {
  top: number;
  height: number;
}

interface Drag {
  key: number;
  from: number;
  pointerId: number;
  /** Where the press began, in page coordinates. */
  startY: number;
  lastClientY: number;
  /** The rows' places when the drag began, in page coordinates, in the current order. */
  slots: Slot[];
  target: number;
  started: boolean;
  frame: number;
}

/**
 * The rows of an order check: drag a row (by its grip on a touch screen) and
 * the others make room; drop it and it glides into place. The arrow buttons
 * move one step, for the keyboard, and glide too.
 */
export function OrderList({
  items,
  order,
  disabled,
  checked,
  onReorder,
}: {
  /** Each item's HTML, by its index in the right order. */
  items: string[];
  order: number[];
  disabled: boolean;
  checked: boolean;
  onReorder: (next: number[]) => void;
}) {
  const rows = useRef(new Map<number, HTMLLIElement>());
  const drag = useRef<Drag | undefined>(undefined);
  /** Where each row was on screen just before the order changed: to glide from. */
  const before = useRef<Map<number, number> | undefined>(undefined);
  const [said, setSaid] = useState('');

  const glide = () => (reducedMotion() ? 'none' : GLIDE);

  const remember = () => {
    const tops = new Map<number, number>();
    for (const [key, row] of rows.current) tops.set(key, row.getBoundingClientRect().top);
    before.current = tops;
  };

  // FLIP: each row starts where it was and glides to where the new order puts it.
  useLayoutEffect(() => {
    const tops = before.current;
    before.current = undefined;
    if (tops === undefined) return;
    // Measure each row at its new place, without what a drag left on it.
    for (const row of rows.current.values()) {
      row.style.transition = 'none';
      row.style.transform = '';
    }
    for (const [key, row] of rows.current) {
      const was = tops.get(key);
      if (was === undefined) continue;
      const by = was - row.getBoundingClientRect().top;
      row.style.transform = by === 0 ? '' : `translateY(${by}px)`;
    }
    // One layout with the rows where they were, then let them go.
    void document.body.offsetHeight;
    for (const row of rows.current.values()) {
      row.style.transition = glide();
      row.style.transform = '';
    }
  }, [order]);

  const commit = (next: number[], to: number, item: number) => {
    remember();
    onReorder(next);
    setSaid(`Moved to position ${to + 1} of ${next.length}: ${textOf(items[item] ?? '')}`);
  };

  const step = (from: number, by: number) => {
    const to = from + by;
    if (to < 0 || to >= order.length || disabled) return;
    const next = [...order];
    [next[from], next[to]] = [next[to] as number, next[from] as number];
    commit(next, to, next[to] as number);
  };

  /** Places the dragged row under the pointer, and the others out of its way. */
  const follow = () => {
    const d = drag.current;
    if (d === undefined) return;
    const first = d.slots[0] as Slot;
    const last = d.slots.at(-1) as Slot;
    const own = d.slots[d.from] as Slot;
    const raw = d.lastClientY + window.scrollY - d.startY;
    // Never past the list's ends.
    const dy = Math.min(
      Math.max(raw, first.top - own.top),
      last.top + last.height - own.top - own.height,
    );
    const center = own.top + dy + own.height / 2;
    let target = d.from;
    for (let j = d.from + 1; j < d.slots.length; j++) {
      const slot = d.slots[j] as Slot;
      if (center >= slot.top + slot.height / 2) target = j;
    }
    for (let j = d.from - 1; j >= 0; j--) {
      const slot = d.slots[j] as Slot;
      if (center <= slot.top + slot.height / 2) target = j;
    }
    const gap = d.slots.length > 1 ? (d.slots[1] as Slot).top - first.top - first.height : 0;
    const room = own.height + gap;
    order.forEach((key, j) => {
      const row = rows.current.get(key);
      if (row === undefined) return;
      if (j === d.from) {
        row.style.transform = `translateY(${dy}px) scale(1.02)`;
        return;
      }
      const by = d.from < j && j <= target ? -room : target <= j && j < d.from ? room : 0;
      row.style.transform = by === 0 ? '' : `translateY(${by}px)`;
    });
    d.target = target;
  };

  /** While a drag is near the window's edge, scroll, faster the closer it gets. */
  const scroll = () => {
    const d = drag.current;
    if (d === undefined) return;
    const y = d.lastClientY;
    const speed =
      y < EDGE
        ? -(EDGE - y) / 3
        : y > window.innerHeight - EDGE
          ? (y - window.innerHeight + EDGE) / 3
          : 0;
    if (speed !== 0) {
      window.scrollBy(0, speed);
      follow();
    }
    d.frame = requestAnimationFrame(scroll);
  };

  const down = (event: PointerEvent, index: number, key: number) => {
    if (disabled || event.button !== 0 || drag.current !== undefined) return;
    const on = event.target as Element;
    if (on.closest('button, a') !== null) return;
    // On a touch screen, only the grip drags: the rest of the row scrolls the page.
    if (event.pointerType !== 'mouse' && on.closest('.order-grip') === null) return;
    const row = rows.current.get(key);
    if (row === undefined) return;
    const slots = order.map((k) => {
      const rect = rows.current.get(k)?.getBoundingClientRect();
      return { top: (rect?.top ?? 0) + window.scrollY, height: rect?.height ?? 0 };
    });
    drag.current = {
      key,
      from: index,
      pointerId: event.pointerId,
      startY: event.clientY + window.scrollY,
      lastClientY: event.clientY,
      slots,
      target: index,
      started: false,
      frame: 0,
    };
    row.setPointerCapture(event.pointerId);
    if (event.pointerType === 'mouse') event.preventDefault();
  };

  const move = (event: PointerEvent) => {
    const d = drag.current;
    if (d === undefined || event.pointerId !== d.pointerId) return;
    d.lastClientY = event.clientY;
    if (!d.started) {
      if (Math.abs(event.clientY + window.scrollY - d.startY) < SLOP) return;
      d.started = true;
      const motion = glide();
      for (const [key, row] of rows.current) row.style.transition = key === d.key ? LIFT : motion;
      rows.current.get(d.key)?.classList.add('dragging');
      document.body.classList.add('order-dragging');
      d.frame = requestAnimationFrame(scroll);
    }
    follow();
  };

  const up = (event: PointerEvent) => {
    const d = drag.current;
    if (d === undefined || event.pointerId !== d.pointerId) return;
    drag.current = undefined;
    cancelAnimationFrame(d.frame);
    if (!d.started) return;
    document.body.classList.remove('order-dragging');
    const row = rows.current.get(d.key);
    row?.classList.remove('dragging');
    if (d.target === d.from || event.type === 'pointercancel') {
      // Back where it was: everything glides home.
      for (const r of rows.current.values()) {
        r.style.transition = glide();
        r.style.transform = '';
      }
      return;
    }
    const next = [...order];
    next.splice(d.from, 1);
    next.splice(d.target, 0, d.key);
    // Glide from where each row is on screen now (the dragged one under the pointer).
    commit(next, d.target, d.key);
  };

  return (
    <>
      <ol class={`order${disabled ? '' : ' sortable'}`}>
        {order.map((item, i) => (
          <li
            key={item}
            ref={(row) => {
              if (row === null) rows.current.delete(item);
              else rows.current.set(item, row);
            }}
            class={checked ? (item === i ? 'right' : 'wrong') : ''}
            onPointerDown={(event) => down(event, i, item)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onLostPointerCapture={up}
          >
            {!disabled && (
              <span class="order-grip" aria-hidden="true" title="Drag to reorder">
                <svg viewBox="0 0 10 16" width="10" height="16">
                  {[3, 8, 13].map((y) =>
                    [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />),
                  )}
                </svg>
              </span>
            )}
            <span class="order-text" {...html(items[item] ?? '')} />
            <span class="order-moves">
              <button
                type="button"
                class="icon-btn"
                aria-label="Move up"
                disabled={i === 0 || disabled}
                onClick={() => step(i, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                class="icon-btn"
                aria-label="Move down"
                disabled={i === order.length - 1 || disabled}
                onClick={() => step(i, 1)}
              >
                ↓
              </button>
            </span>
          </li>
        ))}
      </ol>
      <span class="sr-only" aria-live="polite">
        {said}
      </span>
    </>
  );
}

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
