import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { CodeTourBlock, QnaView, TourStop } from '../../../src/shared/types';
import { agentAvailability, useApp } from '../state';
import { AskPanel, nearbyQna } from './Ask';
import { html, StopCode } from './blocks';
import { useExpand } from './Expand';

/** What the panel beside the code shows: the stop's note, a part's, or lines to ask about. */
type Shown =
  { kind: 'stop' } | { kind: 'part'; index: number } | { kind: 'lines'; from: number; to: number };

/** The part a line (from 1) belongs to, the last written first: a part inside another wins. */
function partAt(stop: TourStop, line: number): number | undefined {
  const parts = stop.parts ?? [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    if (part !== undefined && part.from <= line && line <= part.to) return i;
  }
  return undefined;
}

/** The line (from 1) a node of the code is on, if it is in the code. */
function lineOf(node: Node | null, lines: Element[]): number | undefined {
  const element = node instanceof Element ? node : node?.parentElement;
  const line = element?.closest('.line');
  if (line === null || line === undefined) return undefined;
  const index = lines.indexOf(line);
  return index < 0 ? undefined : index + 1;
}

const circled = (n: number) => (n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : `(${n})`);

/** The lines as the file counts them: `12–14`. */
function lineRange(stop: TourStop, from: number, to: number): string {
  const first = stop.startLine + from - 1;
  const last = stop.startLine + to - 1;
  return first === last ? `${first}` : `${first}–${last}`;
}

/** Ask about lines a reader selected, on the model chosen. */
function LinesAsk({
  lesson,
  block,
  stop,
  at,
  lines,
  qna,
  onClose,
}: {
  lesson: string;
  block: CodeTourBlock;
  stop: TourStop;
  at: number;
  lines: { from: number; to: number };
  qna: QnaView[];
  onClose: () => void;
}) {
  const range = lineRange(stop, lines.from, lines.to);
  const askable = { id: block.id, refs: [stop.anchor.split('#')[0] ?? ''] };
  return (
    <div class="tour-lines">
      <div class="tour-lines-head">
        <span>
          Lines {range} <span class="muted">· no note on these lines</span>
        </span>
        <button type="button" class="btn btn-quiet" onClick={onClose}>
          Close
        </button>
      </div>
      <AskPanel
        key={range}
        lesson={lesson}
        block={askable}
        nearby={nearbyQna(qna, askable)}
        focus
        label="Ask about these lines"
        lines={{ stop: at, ...lines, about: `${stop.path}:${range}` }}
      />
    </div>
  );
}

/**
 * The real code, read live by the server, one stop at a time. A stop with
 * parts is split: the code, and beside it a panel with the stop's note;
 * hovering a part marks it, a click shows its note, a second click the
 * stop's again. Selected lines can be asked about.
 */
export function CodeTour({
  block,
  lesson,
  qna,
}: {
  block: CodeTourBlock;
  lesson: string;
  qna: QnaView[];
}) {
  const app = useApp();
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState<Shown>({ kind: 'stop' });
  const [hover, setHover] = useState<number | undefined>(undefined);
  const codeRef = useRef<HTMLDivElement>(null);
  const stop = block.stops[at];
  const parts = stop?.parts ?? [];
  const split = parts.length > 0;
  const canAsk = agentAvailability(app).ok;

  const lines = () => [...(codeRef.current?.querySelectorAll('.code-body .line') ?? [])];

  // Mark the lines: in a part, the part under the pointer, the part chosen, the lines selected.
  useLayoutEffect(() => {
    if (stop === undefined) return;
    const within = (index: number | undefined, n: number) => {
      const part = index === undefined ? undefined : stop.parts?.[index];
      return part !== undefined && part.from <= n && n <= part.to;
    };
    lines().forEach((line, i) => {
      const n = i + 1;
      line.classList.toggle('in-part', partAt(stop, n) !== undefined);
      line.classList.toggle('part-hover', within(hover, n));
      line.classList.toggle('part-on', shown.kind === 'part' && within(shown.index, n));
      line.classList.toggle('lines-on', shown.kind === 'lines' && shown.from <= n && n <= shown.to);
    });
  }, [stop, hover, shown]);

  const expand = useExpand('code');
  if (stop === undefined) return null;
  const many = block.stops.length > 1;

  const go = (next: number) => {
    setAt(next);
    setShown({ kind: 'stop' });
    setHover(undefined);
  };

  const toggle = (index: number) =>
    setShown(
      shown.kind === 'part' && shown.index === index ? { kind: 'stop' } : { kind: 'part', index },
    );

  const onClick = (event: MouseEvent) => {
    const selection = window.getSelection();
    if (selection !== null && !selection.isCollapsed) return;
    const line = lineOf(event.target as Node, lines());
    const part = line === undefined ? undefined : partAt(stop, line);
    if (part !== undefined) toggle(part);
  };

  // A selection across lines: ask about them.
  const onMouseUp = () => {
    if (!canAsk) return;
    const selection = window.getSelection();
    if (selection === null || selection.isCollapsed) return;
    const all = lines();
    const a = lineOf(selection.anchorNode, all);
    const b = lineOf(selection.focusNode, all);
    if (a === undefined || b === undefined) return;
    setShown({ kind: 'lines', from: Math.min(a, b), to: Math.max(a, b) });
  };

  const onMouseOver = (event: MouseEvent) => {
    const line = lineOf(event.target as Node, lines());
    setHover(line === undefined ? undefined : partAt(stop, line));
  };

  const chosen = shown.kind === 'part' ? parts[shown.index] : undefined;
  const linesAsk =
    shown.kind === 'lines' ? (
      <LinesAsk
        lesson={lesson}
        block={block}
        stop={stop}
        at={at}
        lines={shown}
        qna={qna}
        onClose={() => setShown({ kind: 'stop' })}
      />
    ) : null;

  const code = (
    // biome-ignore lint/a11y/noStaticElementInteractions: the parts are reached by keyboard from the panel's numbers.
    // biome-ignore lint/a11y/useKeyWithClickEvents: as above.
    // biome-ignore lint/a11y/useKeyWithMouseEvents: as above.
    <div
      ref={codeRef}
      class={split ? 'tour-code has-parts' : 'tour-code'}
      onClick={onClick}
      onMouseUp={onMouseUp}
      onMouseOver={split ? onMouseOver : undefined}
      onMouseLeave={() => setHover(undefined)}
    >
      <StopCode
        stop={stop}
        {...(block.title !== '' ? { headStyle: { background: 'var(--surface)' } } : {})}
      />
    </div>
  );

  return (
    <section
      ref={expand.ref}
      tabIndex={-1}
      class={`code-card${expand.cls}`}
      aria-label={block.title || 'Code tour'}
    >
      {expand.button}
      {block.title !== '' && (
        <div style={{ padding: '14px 16px 0', background: 'var(--surface)' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>{block.title}</h2>
        </div>
      )}
      {split ? (
        <div class="tour-split">
          {code}
          <aside class="tour-panel" aria-label="Notes on this code">
            <div class="tour-panel-head" role="toolbar" aria-label="Parts of this code">
              {parts.map((part, index) => (
                <button
                  type="button"
                  key={`${part.from}-${part.to}`}
                  class={
                    shown.kind === 'part' && shown.index === index ? 'part-chip on' : 'part-chip'
                  }
                  aria-pressed={shown.kind === 'part' && shown.index === index}
                  aria-label={`Part ${index + 1}: line ${lineRange(stop, part.from, part.to)}`}
                  onMouseEnter={() => setHover(index)}
                  onMouseLeave={() => setHover(undefined)}
                  onClick={() => toggle(index)}
                >
                  {circled(index + 1)}
                </button>
              ))}
              <span class="muted tour-panel-hint">
                {shown.kind === 'part'
                  ? `${chosen !== undefined && chosen.to > chosen.from ? 'Lines' : 'Line'} ${lineRange(stop, chosen?.from ?? 1, chosen?.to ?? 1)}`
                  : canAsk
                    ? 'Click a marked block · select lines to ask'
                    : 'Click a marked block'}
              </span>
            </div>
            {linesAsk ??
              (chosen !== undefined ? (
                <div class="tour-panel-note prose" aria-live="polite" {...html(chosen.noteHtml)} />
              ) : stop.noteHtml !== '' ? (
                <div class="tour-panel-note prose" {...html(stop.noteHtml)} />
              ) : (
                <div class="tour-panel-note muted">Click a marked block to read what it does.</div>
              ))}
          </aside>
        </div>
      ) : (
        <>
          {code}
          {linesAsk}
          {linesAsk === null && stop.noteHtml !== '' && (
            <div class="tour-note prose" {...html(stop.noteHtml)} />
          )}
        </>
      )}
      {many && (
        <div class="tour-nav">
          <button type="button" class="btn" disabled={at === 0} onClick={() => go(at - 1)}>
            Back
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={at === block.stops.length - 1}
            onClick={() => go(at + 1)}
          >
            Next stop
          </button>
          <div class="rail" aria-hidden="true">
            <div class="rail-fill" style={{ width: `${((at + 1) / block.stops.length) * 100}%` }} />
          </div>
          <span class="muted" style={{ fontSize: '13px' }}>
            Stop {at + 1} of {block.stops.length}
          </span>
        </div>
      )}
    </section>
  );
}
