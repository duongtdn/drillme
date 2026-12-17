import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CheckBlock, QnaView, StepperBlock } from '../../../src/shared/types';
import { AskedCount, AskPanel, nearbyQna, useAsked } from './Ask';
import { type DiagramMarks, DiagramSvg, html, StopCode } from './blocks';

type Point = { x: number; y: number };

export const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How long the token takes between two steps, and how long Play waits on each. */
export const TRAVEL_MS = 900;
export const PLAY_MS = 3200;

function centerOf(block: StepperBlock, id: string): Point | undefined {
  const node = block.diagram.nodes.find((n) => n.id === id);
  return node === undefined
    ? undefined
    : { x: node.x + node.width / 2, y: node.y + node.height / 2 };
}

/** The way from one step's entity to the next: along their edge, else straight. */
function wayOf(
  block: StepperBlock,
  from: string,
  to: string,
): { points: Point[]; related: boolean } {
  const a = centerOf(block, from);
  const b = centerOf(block, to);
  if (a === undefined || b === undefined)
    return { points: b === undefined ? [] : [b], related: false };
  const forward = block.diagram.edges.find((e) => e.from === from && e.to === to);
  const backward = block.diagram.edges.find((e) => e.from === to && e.to === from);
  const edge =
    forward?.points ?? (backward === undefined ? undefined : [...backward.points].reverse());
  return edge === undefined
    ? { points: [a, b], related: false }
    : { points: [a, ...edge, b], related: true };
}

/** The point at `t` (0 to 1) along a polyline. */
export function along(points: Point[], t: number): Point {
  const lengths = points
    .slice(1)
    .map((p, i) => Math.hypot(p.x - (points[i]?.x ?? 0), p.y - (points[i]?.y ?? 0)));
  let left = lengths.reduce((sum, l) => sum + l, 0) * t;
  for (const [i, length] of lengths.entries()) {
    const a = points[i] as Point;
    const b = points[i + 1] as Point;
    if (left <= length || i === lengths.length - 1) {
      const k = length === 0 ? 1 : Math.min(1, left / length);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    left -= length;
  }
  return points.at(-1) ?? { x: 0, y: 0 };
}

export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** A flow over time, on the map's diagram: a token travels from step to step. */
export function Stepper({ block }: { block: StepperBlock }) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [token, setToken] = useState<Point | undefined>(() =>
    centerOf(block, block.steps[0]?.at ?? ''),
  );
  const frame = useRef<number | undefined>(undefined);
  const step = block.steps[at];
  const count = block.steps.length;

  const go = (next: number, byPlay = false) => {
    if (next < 0 || next >= count || next === at) return;
    if (!byPlay) setPlaying(false);
    const from = block.steps[at]?.at ?? '';
    const to = block.steps[next]?.at ?? '';
    setAt(next);
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    const way = wayOf(block, from, to);
    if (Math.abs(next - at) !== 1 || reducedMotion() || way.points.length < 2) {
      setToken(centerOf(block, to));
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / TRAVEL_MS);
      setToken(along(way.points, ease(t)));
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    if (!playing) return;
    if (at >= count - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(
      () => go(at + 1, true),
      at === 0 && token !== undefined ? 900 : PLAY_MS,
    );
    return () => clearTimeout(timer);
  }, [playing, at]);

  useEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const marks = useMemo<DiagramMarks>(() => {
    const visited = new Set<string>();
    const walked = new Set<string>();
    const dashed: NonNullable<DiagramMarks['dashed']> = [];
    for (let i = 0; i <= at; i++) {
      const here = block.steps[i]?.at ?? '';
      visited.add(here);
      const previous = i > 0 ? block.steps[i - 1]?.at : undefined;
      if (previous !== undefined && previous !== here) {
        walked.add(`${previous}>${here}`);
        const way = wayOf(block, previous, here);
        const a = way.points[0];
        const b = way.points.at(-1);
        if (!way.related && a !== undefined && b !== undefined)
          dashed.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      }
    }
    return {
      lit: step?.at ?? '',
      visited,
      walked,
      dashed,
      ...(token === undefined ? {} : { token }),
    };
  }, [at, token]);

  if (step === undefined) return null;
  const titleOf = (id: string) => block.diagram.nodes.find((n) => n.id === id)?.label ?? id;
  const label = `Stepper: ${block.title || 'a flow'}. ${block.steps
    .map((s, i) => `Step ${i + 1}: ${titleOf(s.at)}.`)
    .join(' ')}`;
  return (
    <section class="card stepper" aria-label={block.title || 'Stepper'}>
      <div class="card-head">
        <h2>{block.title}</h2>
        <span class="muted" style={{ fontSize: '13px' }} aria-live="polite">
          Step {at + 1} of {count} · {titleOf(step.at)}
        </span>
      </div>
      <div class="diagram">
        <DiagramSvg block={block.diagram} marks={marks} label={label} />
      </div>
      <div class="stepper-text">
        {step.problem !== undefined && <div class="problem">{step.problem}</div>}
        <div class="prose" {...html(step.noteHtml)} />
      </div>
      {step.code !== undefined && showCode && (
        <div class="stepper-code">
          <StopCode stop={step.code} />
        </div>
      )}
      <div class="tour-nav">
        <button type="button" class="btn" disabled={at === 0} onClick={() => go(at - 1)}>
          Back
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={at === count - 1}
          onClick={() => go(at + 1)}
        >
          Next step
        </button>
        <button
          type="button"
          class="btn"
          aria-pressed={playing}
          onClick={() => {
            if (playing) setPlaying(false);
            else {
              if (at === count - 1) {
                setAt(0);
                setToken(centerOf(block, block.steps[0]?.at ?? ''));
              }
              setPlaying(true);
            }
          }}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        {step.code !== undefined && (
          <button
            type="button"
            class="btn"
            aria-expanded={showCode}
            onClick={() => setShowCode(!showCode)}
          >
            {showCode ? 'Hide code' : 'Show code'}
          </button>
        )}
        <div class="rail" aria-hidden="true">
          <div class="rail-fill" style={{ width: `${((at + 1) / count) * 100}%` }} />
        </div>
      </div>
    </section>
  );
}

function shuffled<T>(items: T[], seed: string): T[] {
  // A fixed shuffle per block, so a reload shows the same order; never the right order.
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = (h * 1103515245 + 12345) | 0;
    const j = Math.abs(h) % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  if (out.length > 1 && out.every((item, i) => item === items[i])) out.push(out.shift() as T);
  return out;
}

const triedKey = (lesson: string, block: string) => `drillme-tried:${lesson}:${block}`;

/** A predict or a self-check. Nothing is scored: the page only remembers, here, that it was tried. */
export function Check({
  lesson,
  block,
  qna,
}: {
  lesson: string;
  block: CheckBlock;
  qna: QnaView[];
}) {
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const [order, setOrder] = useState(() =>
    shuffled(
      block.items.map((_, i) => i),
      block.id,
    ),
  );
  const rights = useMemo(
    () =>
      shuffled(
        block.pairs.map((_, i) => i),
        `${block.id}-r`,
      ),
    [block.id],
  );
  const [matches, setMatches] = useState<(number | undefined)[]>(() =>
    block.pairs.map(() => undefined),
  );
  const [checked, setChecked] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [asking, setAsking] = useState(false);
  const asked = useAsked(lesson, block.id);
  const [triedBefore] = useState(() => localStorage.getItem(triedKey(lesson, block.id)) !== null);
  const predict = block.kind === 'predict';

  const tried = () => localStorage.setItem(triedKey(lesson, block.id), new Date().toISOString());
  const strip = (value: string) =>
    value
      .replace(/<[^>]+>/g, '')
      .trim()
      .replace(/\.$/, '');

  let right = false;
  let answer = '';
  if (block.mode === 'choice' && picked !== undefined) {
    right = block.choices[picked]?.right === true;
    answer = strip(block.choices[picked]?.html ?? '');
  } else if (block.mode === 'order') {
    right = order.every((item, i) => item === i);
    answer = order.map((item, i) => `${i + 1}. ${strip(block.items[item] ?? '')}`).join('; ');
  } else if (block.mode === 'match') {
    right = matches.every((m, i) => m === i);
    answer = block.pairs
      .map((pair, i) => {
        const m = matches[i];
        return `${strip(pair.left)} → ${m === undefined ? '?' : strip(block.pairs[m]?.right ?? '')}`;
      })
      .join('; ');
  }
  const done = revealed || (checked && right);

  const choose = (index: number) => {
    if (done) return;
    setPicked(index);
    setChecked(true);
    tried();
    if (predict || block.choices[index]?.right) setRevealed(true);
  };
  const move = (from: number, by: number) => {
    const to = from + by;
    if (to < 0 || to >= order.length || done) return;
    const next = [...order];
    [next[from], next[to]] = [next[to] as number, next[from] as number];
    setOrder(next);
    setChecked(false);
  };

  return (
    <section class="card check" aria-label={predict ? 'Predict' : 'Check yourself'}>
      <div class="check-kicker">
        {predict ? 'Predict' : 'Check yourself'}
        {triedBefore && !checked && <span class="muted"> · tried before</span>}
      </div>
      <h2 class="check-title" {...html(block.titleHtml)} />
      {block.problem !== undefined && <div class="problem">{block.problem}</div>}

      {block.mode === 'choice' && (
        <div class="choices">
          {block.choices.map((choice, i) => {
            const state =
              picked === i
                ? choice.right
                  ? ' right'
                  : ' wrong'
                : done && choice.right
                  ? ' right'
                  : '';
            return (
              <div key={choice.html}>
                <button
                  type="button"
                  class={`choice${state}`}
                  aria-pressed={picked === i}
                  disabled={done && picked !== i && !choice.right}
                  onClick={() => choose(i)}
                  {...html(choice.html)}
                />
                {picked === i && choice.explainHtml !== '' && (
                  <div class="choice-why prose" {...html(choice.explainHtml)} />
                )}
              </div>
            );
          })}
        </div>
      )}

      {block.mode === 'order' && (
        <ol class="order">
          {order.map((item, i) => (
            <li key={item} class={checked ? (item === i ? 'right' : 'wrong') : ''}>
              <span {...html(block.items[item] ?? '')} />
              <span class="order-moves">
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Move up"
                  disabled={i === 0 || done}
                  onClick={() => move(i, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Move down"
                  disabled={i === order.length - 1 || done}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
              </span>
            </li>
          ))}
        </ol>
      )}

      {block.mode === 'match' && (
        <div class="match">
          {block.pairs.map((pair, i) => (
            <label key={pair.left} class={checked ? (matches[i] === i ? 'right' : 'wrong') : ''}>
              <span {...html(pair.left)} />
              <select
                value={matches[i] === undefined ? '' : String(matches[i])}
                disabled={done}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  const next = [...matches];
                  next[i] = value === '' ? undefined : Number(value);
                  setMatches(next);
                  setChecked(false);
                }}
              >
                <option value="">Choose…</option>
                {rights.map((r) => (
                  <option key={r} value={String(r)}>
                    {strip(block.pairs[r]?.right ?? '')}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      <div class="check-actions">
        {block.mode !== 'choice' && !done && (
          <button
            type="button"
            class="btn btn-primary"
            disabled={block.mode === 'match' && matches.some((m) => m === undefined)}
            onClick={() => {
              setChecked(true);
              tried();
            }}
          >
            Check
          </button>
        )}
        {checked && !right && !revealed && (
          <>
            <span class="muted">
              {block.mode === 'choice'
                ? 'Not this one. Try another.'
                : 'Not yet: the marked ones are out of place.'}
            </span>
            <button type="button" class="btn" onClick={() => setRevealed(true)}>
              Show the answer
            </button>
          </>
        )}
        {checked && (
          <button
            type="button"
            class="btn"
            aria-expanded={asking}
            onClick={() => setAsking(!asking)}
          >
            Ask about my answer
            <AskedCount count={asked} />
          </button>
        )}
      </div>

      {done && (
        <div class="reveal">
          <b>{right ? 'Right.' : predict ? 'Not quite.' : 'The answer:'}</b>
          {block.mode === 'order' && revealed && !right && (
            <ol>
              {block.items.map((item) => (
                <li key={item} {...html(item)} />
              ))}
            </ol>
          )}
          {block.mode === 'match' && revealed && !right && (
            <ul>
              {block.pairs.map((pair) => (
                <li key={pair.left} {...html(`${pair.left} → ${pair.right}`)} />
              ))}
            </ul>
          )}
          {block.revealHtml !== '' && <div class="prose" {...html(block.revealHtml)} />}
        </div>
      )}

      {asking && (
        <AskPanel
          lesson={lesson}
          block={block}
          nearby={nearbyQna(qna, block)}
          focus
          label="Ask about your answer"
          initial={`My answer: ${answer}. `}
        />
      )}
    </section>
  );
}
