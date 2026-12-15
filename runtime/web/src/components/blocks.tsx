import { useState } from 'preact/hooks';
import type {
  CodeBlock,
  CodeTourBlock,
  DiagramBlock,
  HeadingBlock,
  UnsupportedBlock,
} from '../../../src/shared/types';

/** HTML the server made safe (sanitized Markdown, highlighted code). */
const html = (value: string) => ({ dangerouslySetInnerHTML: { __html: value } });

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

/** A static diagram of map entities and their relations, laid out by the server. */
export function Diagram({ block }: { block: DiagramBlock }) {
  const [on, setOn] = useState<string | undefined>(undefined);
  const near = (id: string) =>
    on !== undefined &&
    (id === on ||
      block.edges.some((e) => (e.from === on && e.to === id) || (e.to === on && e.from === id)));
  const path = (points: { x: number; y: number }[]) =>
    points.length === 0
      ? ''
      : `M${points[0]?.x},${points[0]?.y} ${points
          .slice(1)
          .map((p) => `L${p.x},${p.y}`)
          .join(' ')}`;
  const label = `Diagram: ${block.title || 'how the parts relate'}. ${block.edges
    .map((e) => {
      const from = block.nodes.find((n) => n.id === e.from)?.label;
      const to = block.nodes.find((n) => n.id === e.to)?.label;
      return `${from} ${e.label} ${to}.`;
    })
    .join(' ')}`;
  return (
    <section class="card" aria-label={block.title || 'Diagram'}>
      {block.title !== '' && (
        <div class="card-head">
          <h2>{block.title}</h2>
        </div>
      )}
      <div class="diagram">
        <svg
          viewBox={`0 0 ${block.width} ${block.height}`}
          width={block.width}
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
            return (
              <g class="edge" key={`${edge.from}-${edge.to}-${edge.label}`}>
                <path d={path(edge.points)} marker-end={`url(#arrow-${block.id})`} />
                {mid !== undefined && edge.label !== '' && (
                  <text x={mid.x} y={mid.y - 4} text-anchor="middle">
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}
          {block.nodes.map((node) => (
            // biome-ignore lint/a11y/noStaticElementInteractions: hover only highlights; the label above says it all
            <g
              class={`node${near(node.id) ? ' on' : ''}`}
              key={node.id}
              onMouseEnter={() => setOn(node.id)}
              onMouseLeave={() => setOn(undefined)}
            >
              <rect x={node.x} y={node.y} width={node.width} height={node.height} rx="10" />
              <text class="kind" x={node.x + 14} y={node.y + 21}>
                {node.kind}
              </text>
              <text class="label" x={node.x + 14} y={node.y + 41}>
                {node.label}
              </text>
            </g>
          ))}
        </svg>
        {block.problem !== undefined && <div class="problem">{block.problem}</div>}
      </div>
    </section>
  );
}

/** The real code, read live by the server, one stop at a time. */
export function CodeTour({ block }: { block: CodeTourBlock }) {
  const [at, setAt] = useState(0);
  const stop = block.stops[at];
  if (stop === undefined) return null;
  const many = block.stops.length > 1;
  return (
    <section class="code-card" aria-label={block.title || 'Code tour'}>
      {block.title !== '' && (
        <div style={{ padding: '14px 16px 0', background: 'var(--surface)' }}>
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>{block.title}</h2>
        </div>
      )}
      {stop.problem === undefined ? (
        <>
          <div
            class="code-head"
            style={block.title !== '' ? { background: 'var(--surface)' } : undefined}
          >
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
      ) : (
        <div class="problem">
          This code could not be shown: {stop.problem} The course needs an update (
          <code>/drillme:update</code>).
        </div>
      )}
      {stop.noteHtml !== '' && <div class="tour-note prose" {...html(stop.noteHtml)} />}
      {many && (
        <div class="tour-nav">
          <button type="button" class="btn" disabled={at === 0} onClick={() => setAt(at - 1)}>
            Back
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={at === block.stops.length - 1}
            onClick={() => setAt(at + 1)}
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
