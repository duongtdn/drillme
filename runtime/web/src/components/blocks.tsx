import type { CSSProperties } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type {
  CodeBlock,
  DiagramBlock,
  HeadingBlock,
  TourStop,
  UnsupportedBlock,
} from '../../../src/shared/types';
import { useExpand } from './Expand';

/**
 * A label of a few lines in an SVG shape: `x` is its left edge (`start`) or
 * its middle (`middle`), `y` the first line's baseline. A line the font draws
 * wider than `max` (the server's estimate fell short) is squeezed to fit, so
 * no text leaves its box.
 */
export function SvgLabel({
  lines,
  x,
  y,
  max,
  line = 17,
  anchor = 'start',
  className,
}: {
  lines: string[];
  x: number;
  y: number;
  max: number;
  line?: number;
  anchor?: 'start' | 'middle';
  className?: string;
}) {
  const text = useRef<SVGTextElement>(null);
  useLayoutEffect(() => {
    for (const span of Array.from(text.current?.querySelectorAll('tspan') ?? [])) {
      span.removeAttribute('textLength');
      span.removeAttribute('lengthAdjust');
      if (span.getComputedTextLength() > max) {
        span.setAttribute('textLength', String(max));
        span.setAttribute('lengthAdjust', 'spacingAndGlyphs');
      }
    }
  }, [lines.join('\n'), max]);
  return (
    <text ref={text} class={className} x={x} y={y} text-anchor={anchor}>
      {lines.map((part, i) => (
        <tspan key={`${i}-${part}`} x={x} dy={i === 0 ? 0 : line}>
          {part}
        </tspan>
      ))}
    </text>
  );
}

/** HTML the server made safe (sanitized Markdown, highlighted code). */
export const html = (value: string) => ({ dangerouslySetInnerHTML: { __html: value } });

export function Heading({ block }: { block: HeadingBlock }) {
  const Tag = block.depth <= 2 ? 'h2' : 'h3';
  return <Tag class="block-heading" id={block.id} {...html(block.html)} />;
}

export function Code({ block }: { block: CodeBlock }) {
  return <div class="prose-code" {...html(block.html)} />;
}

export function Unsupported({ block }: { block: UnsupportedBlock }) {
  return (
    <div class="notice muted" style={{ margin: '0 0 24px' }}>
      An activity of this lesson ({block.name}) needs a newer drillme to show.
    </div>
  );
}

export const pathOf = (points: { x: number; y: number }[]) =>
  points.length === 0
    ? ''
    : `M${points[0]?.x},${points[0]?.y} ${points
        .slice(1)
        .map((p) => `L${p.x},${p.y}`)
        .join(' ')}`;

/** What a stepper adds to a diagram: the step's entity lit, the way walked, the token. */
export interface DiagramMarks {
  lit?: string;
  visited?: Set<string>;
  /** Edges walked, as `from>to`. */
  walked?: Set<string>;
  /** A line drawn dashed between two entities the map does not relate. */
  dashed?: { x1: number; y1: number; x2: number; y2: number }[];
  token?: { x: number; y: number };
}

/** The SVG of a diagram laid out by the server. */
export function DiagramSvg({
  block,
  marks = {},
  label,
}: {
  block: DiagramBlock;
  marks?: DiagramMarks;
  label: string;
}) {
  const [on, setOn] = useState<string | undefined>(undefined);
  const near = (id: string) =>
    on !== undefined &&
    (id === on ||
      block.edges.some((e) => (e.from === on && e.to === id) || (e.to === on && e.from === id)));
  return (
    <svg
      viewBox={`0 0 ${block.width} ${block.height}`}
      width={block.width}
      style={{ '--w': `${block.width}px`, '--h': `${block.height}px` }}
      role="img"
      aria-label={label}
    >
      <defs>
        <marker
          id={`arrow-${block.id}`}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 z" fill="var(--muted)" />
        </marker>
      </defs>
      {block.edges.map((edge) => {
        const mid = edge.points[Math.floor(edge.points.length / 2)];
        const walked =
          marks.walked?.has(`${edge.from}>${edge.to}`) ||
          marks.walked?.has(`${edge.to}>${edge.from}`);
        return (
          <g class={`edge${walked ? ' walked' : ''}`} key={`${edge.from}-${edge.to}-${edge.label}`}>
            <path d={pathOf(edge.points)} marker-end={`url(#arrow-${block.id})`} />
            {mid !== undefined && edge.label !== '' && (
              <text x={mid.x} y={mid.y - 4} text-anchor="middle">
                {edge.label}
              </text>
            )}
          </g>
        );
      })}
      {(marks.dashed ?? []).map((line) => (
        <line
          class="edge-dashed"
          key={`${line.x1},${line.y1},${line.x2},${line.y2}`}
          x1={line.x1}
          y1={line.y1}
          x2={line.x2}
          y2={line.y2}
        />
      ))}
      {block.nodes.map((node) => {
        const classes = ['node'];
        if (near(node.id)) classes.push('on');
        if (block.highlight?.includes(node.id)) classes.push('here');
        if (marks.lit === node.id) classes.push('lit');
        else if (marks.visited?.has(node.id)) classes.push('visited');
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: hover only highlights; the label says it all
          <g
            class={classes.join(' ')}
            key={node.id}
            onMouseEnter={() => setOn(node.id)}
            onMouseLeave={() => setOn(undefined)}
          >
            <rect x={node.x} y={node.y} width={node.width} height={node.height} rx="10" />
            <text class="kind" x={node.x + 14} y={node.y + 21}>
              {node.kind}
            </text>
            <SvgLabel
              className="label"
              lines={node.lines ?? [node.label]}
              x={node.x + 14}
              y={node.y + 41}
              max={node.width - 24}
              line={18}
            />
          </g>
        );
      })}
      {marks.token !== undefined && (
        <circle class="token" cx={marks.token.x} cy={marks.token.y} r="7" />
      )}
    </svg>
  );
}

/** A static diagram of map entities and their relations, laid out by the server. */
export function Diagram({ block }: { block: DiagramBlock }) {
  const here = block.nodes
    .filter((n) => block.highlight?.includes(n.id))
    .map((n) => n.label)
    .join(', ');
  const label = `Diagram: ${block.title || 'how the parts relate'}.${here ? ` This lesson: ${here}.` : ''} ${block.edges
    .map((e) => {
      const from = block.nodes.find((n) => n.id === e.from)?.label;
      const to = block.nodes.find((n) => n.id === e.to)?.label;
      return `${from} ${e.label} ${to}.`;
    })
    .join(' ')}`;
  const expand = useExpand('diagram');
  return (
    <section
      ref={expand.ref}
      tabIndex={-1}
      class={`card diagram-card${expand.cls}`}
      aria-label={block.title || 'Diagram'}
    >
      {expand.button}
      {block.title !== '' && (
        <div class="card-head">
          <h2>{block.title}</h2>
        </div>
      )}
      <div class={block.highlight?.length ? 'diagram has-here' : 'diagram'}>
        <DiagramSvg block={block} label={label} />
        {block.problem !== undefined && <div class="problem">{block.problem}</div>}
      </div>
    </section>
  );
}

/** One stop's code: where it is read from, and the lines. */
export function StopCode({ stop, headStyle }: { stop: TourStop; headStyle?: CSSProperties }) {
  if (stop.problem !== undefined) {
    return (
      <div class="problem">
        This code could not be shown: {stop.problem} The course needs an update (
        <code>/drillme:update</code>).
      </div>
    );
  }
  return (
    <>
      <div class="code-head" style={headStyle}>
        <span>
          {stop.repo} / {stop.path}
        </span>
        {stop.source === 'live' ? (
          <span class="live" title="Read from your working copy now">
            live{stop.commit === undefined ? '' : ` · HEAD ${stop.commit}`}
          </span>
        ) : (
          <span
            class="built"
            title="The code moved since the course was built: this is how it was then"
          >
            as built · {stop.commit} · moved since
          </span>
        )}
      </div>
      <div
        class="code-body"
        style={{ '--start': String(stop.startLine - 1) }}
        {...html(stop.html)}
      />
      {stop.truncated && (
        <div class="muted" style={{ padding: '0 16px 10px', fontSize: '13px' }}>
          … the rest is in the file.
        </div>
      )}
    </>
  );
}
