import { useEffect, useRef, useState } from 'preact/hooks';
import type {
  BehaviourBlock,
  BehaviourEdge,
  BehaviourNode,
  TourStop,
} from '../../../src/shared/types';
import { html, StopCode, SvgLabel } from './blocks';
import { useExpand, useStepKeys } from './Expand';
import { along, ease, PLAY_MS, reducedMotion, TRAVEL_MS } from './forms';

type Point = { x: number; y: number };

/** Where the token rests on a node: its left side, so that it never hides the label. */
const restOf = (node: BehaviourNode | undefined): Point | undefined =>
  node === undefined
    ? undefined
    : node.shape === 'start' || node.shape === 'end'
      ? { x: node.x + node.width / 2, y: node.y + node.height / 2 }
      : { x: node.x, y: node.y + node.height / 2 };

const pathOf = (points: Point[]) =>
  points.length === 0
    ? ''
    : `M${points[0]?.x},${points[0]?.y} ${points
        .slice(1)
        .map((p) => `L${p.x},${p.y}`)
        .join(' ')}`;

const KIND_NAME = { sequence: 'Sequence', states: 'States', activity: 'Activity' } as const;

/** What the panel shows: a step of the scenario, a move the reader made, or an element picked. */
interface Focus {
  title: string;
  html: string[];
  code?: TourStop;
}

/**
 * A sequence, state or activity diagram. Play walks a scenario step by
 * step, the step lit and its note beside; a state or activity diagram can
 * also be driven: from where it stands, the moves it allows are buttons.
 */
export function Behaviour({ block }: { block: BehaviourBlock }) {
  const [scenario, setScenario] = useState(0);
  const [at, setAt] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [driving, setDriving] = useState(false);
  const [here, setHere] = useState<string | undefined>(undefined);
  const [moves, setMoves] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const [hover, setHover] = useState<string | undefined>(undefined);
  const [showCode, setShowCode] = useState(false);
  const [token, setToken] = useState<Point | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);

  const sequence = block.kind === 'sequence';
  const plays = block.scenarios[scenario];
  const steps = plays?.steps ?? [];
  const nodeOf = (id: string | undefined) => block.nodes.find((n) => n.id === id);
  const edgeOf = (id: string | undefined) => block.edges.find((e) => e.id === id);

  // Where the graph stands: in a scenario, the end of the last step taken; driving, where the reader is.
  const standing = driving ? here : at < 0 ? plays?.start : edgeOf(steps[at])?.to;

  const travel = (edge: BehaviourEdge | undefined, to: string | undefined) => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    // The token ends where the edge meets the node (or at rest on it), never on its label.
    const end = edge?.points.at(-1) ?? restOf(nodeOf(to));
    if (sequence) return;
    const way = edge === undefined ? [] : [...edge.points];
    if (edge === undefined || reducedMotion() || way.length < 2) {
      setToken(end);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / TRAVEL_MS);
      setToken(along(way, ease(t)));
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  const go = (next: number, byPlay = false) => {
    if (next < -1 || next >= steps.length) return;
    if (!byPlay) setPlaying(false);
    setPicked(undefined);
    setShowCode(false);
    const forward = next === at + 1;
    setAt(next);
    const edge = edgeOf(steps[next]);
    const to = next < 0 ? plays?.start : edge?.to;
    travel(forward ? edge : undefined, to);
  };

  const chooseScenario = (index: number) => {
    setScenario(index);
    setAt(-1);
    setPlaying(false);
    setDriving(false);
    setPicked(undefined);
    setShowCode(false);
    if (!sequence) setToken(restOf(nodeOf(block.scenarios[index]?.start)));
  };

  const drive = (on: boolean) => {
    setDriving(on);
    setPlaying(false);
    setPicked(undefined);
    setShowCode(false);
    const start = plays?.start ?? block.nodes[0]?.id;
    setHere(start);
    setMoves([]);
    if (on) setToken(restOf(nodeOf(start)));
    else {
      const last = edgeOf(steps[at]);
      setToken(last?.points.at(-1) ?? restOf(nodeOf(plays?.start)));
    }
  };

  const move = (edge: BehaviourEdge) => {
    setPicked(undefined);
    setShowCode(false);
    setMoves([...moves, edge.id]);
    setHere(edge.to);
    travel(edge, edge.to);
  };

  // The token starts where the first scenario starts.
  useEffect(() => {
    if (!sequence) setToken(restOf(nodeOf(plays?.start)));
  }, [block]);

  useEffect(() => {
    if (!playing) return;
    if (at >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => go(at + 1, true), at < 0 ? 600 : PLAY_MS);
    return () => clearTimeout(timer);
  }, [playing, at]);

  useEffect(
    () => () => {
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    },
    [],
  );

  // What the panel says.
  const focusOf = (): Focus => {
    const pickedNode = nodeOf(picked);
    const pickedEdge = edgeOf(picked);
    if (pickedEdge !== undefined) {
      return {
        title: `${nodeOf(pickedEdge.from)?.label ?? pickedEdge.from} → ${nodeOf(pickedEdge.to)?.label ?? pickedEdge.to}${pickedEdge.label ? `: ${pickedEdge.label}` : ''}`,
        html: [pickedEdge.noteHtml],
        ...(pickedEdge.code === undefined ? {} : { code: pickedEdge.code }),
      };
    }
    if (pickedNode !== undefined) {
      return {
        title: pickedNode.label,
        html: [pickedNode.noteHtml],
        ...(pickedNode.code === undefined ? {} : { code: pickedNode.code }),
      };
    }
    if (driving) {
      const last = edgeOf(moves.at(-1));
      const node = nodeOf(here);
      return {
        title:
          last === undefined
            ? `${node?.label ?? ''}: where it starts`
            : `${last.label || 'Then'} → ${node?.label ?? ''}`,
        html: [last?.noteHtml ?? '', node?.noteHtml ?? ''],
        ...((last?.code ?? node?.code) === undefined
          ? {}
          : { code: (last?.code ?? node?.code) as TourStop }),
      };
    }
    const edge = edgeOf(steps[at]);
    if (edge === undefined) {
      return {
        title: plays?.title || block.title || KIND_NAME[block.kind],
        html: [plays?.noteHtml ?? '', sequence ? '' : (nodeOf(plays?.start)?.noteHtml ?? '')],
      };
    }
    const from = nodeOf(edge.from)?.label ?? edge.from;
    const to = nodeOf(edge.to);
    return {
      title: sequence
        ? `${from} → ${to?.label ?? edge.to}: ${edge.label}`
        : `${edge.label || 'Then'} → ${to?.label ?? edge.to}`,
      html: [edge.noteHtml, sequence ? '' : (to?.noteHtml ?? '')],
      ...((edge.code ?? (sequence ? undefined : to?.code)) === undefined
        ? {}
        : { code: (edge.code ?? to?.code) as TourStop }),
    };
  };
  const focus = focusOf();
  const allowed = driving ? block.edges.filter((e) => e.from === here) : [];

  const stepOf = (edgeId: string) => steps.indexOf(edgeId);
  const pick = (id: string) => {
    const index = stepOf(id);
    if (!driving && index >= 0) go(index);
    else setPicked(picked === id ? undefined : id);
  };

  const walked = new Set(driving ? moves : steps.slice(0, at + 1));
  const visited = new Set<string>();
  if (!sequence) {
    if (driving) {
      if (plays?.start ?? block.nodes[0]) visited.add(plays?.start ?? block.nodes[0]?.id ?? '');
    } else if (plays !== undefined) visited.add(plays.start);
    for (const id of walked) visited.add(edgeOf(id)?.to ?? '');
  }

  const label = `${KIND_NAME[block.kind]} diagram: ${block.title}. ${
    sequence
      ? steps
          .map((id, i) => {
            const e = edgeOf(id);
            return `${i + 1}. ${nodeOf(e?.from)?.label} to ${nodeOf(e?.to)?.label}: ${e?.label}.`;
          })
          .join(' ')
      : block.edges
          .map(
            (e) =>
              `${nodeOf(e.from)?.label} ${e.label ? `on ${e.label} ` : ''}to ${nodeOf(e.to)?.label}.`,
          )
          .join(' ')
  }`;

  const togglePlay = () => {
    if (steps.length === 0) return;
    if (playing) setPlaying(false);
    else {
      if (at >= steps.length - 1) go(-1, true);
      setPlaying(true);
    }
  };
  const expand = useExpand('diagram');
  useStepKeys(expand.expanded && !driving, {
    back: () => {
      if (at >= 0) go(at - 1);
    },
    next: () => {
      if (at < steps.length - 1) go(at + 1);
    },
    play: togglePlay,
  });

  return (
    <section
      ref={expand.ref}
      tabIndex={-1}
      class={`card behaviour behaviour-${block.kind}${expand.cls}`}
      aria-label={block.title || label}
    >
      {expand.button}
      <div class="card-head">
        <h2>{block.title}</h2>
        <span class="muted" style={{ fontSize: '13px' }}>
          {KIND_NAME[block.kind]}
        </span>
      </div>
      {block.problems.length > 0 && (
        <div class="problem">This diagram has problems: {block.problems.join(' ')}</div>
      )}
      <div class="beh-split">
        <div class="beh-canvas">
          <svg
            viewBox={`0 0 ${block.width} ${block.height}`}
            width={block.width}
            style={{ '--w': `${block.width}px`, '--h': `${block.height}px` }}
            role="img"
            aria-label={label}
          >
            <defs>
              <marker
                id={`beh-arrow-${block.id}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="9"
                markerHeight="9"
                markerUnits="userSpaceOnUse"
                orient="auto-start-reverse"
              >
                <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
              </marker>
              <marker
                id={`beh-open-${block.id}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="10"
                markerHeight="10"
                markerUnits="userSpaceOnUse"
                orient="auto-start-reverse"
              >
                <path d="M0,0 L10,5 L0,10" fill="none" stroke="context-stroke" stroke-width="1.5" />
              </marker>
            </defs>
            {sequence ? (
              <SequenceSvg
                block={block}
                steps={steps}
                at={driving ? -1 : at}
                hover={hover}
                picked={picked}
                onHover={setHover}
                onPick={pick}
              />
            ) : (
              <GraphSvg
                block={block}
                standing={standing}
                walked={walked}
                visited={visited}
                current={driving ? moves.at(-1) : steps[at]}
                allowed={new Set(allowed.map((e) => e.id))}
                hover={hover}
                picked={picked}
                onHover={setHover}
                onPick={pick}
              />
            )}
            {!sequence && token !== undefined && (
              <circle class="token" cx={token.x} cy={token.y} r="7" />
            )}
          </svg>
        </div>
        <aside class="beh-panel" aria-live="polite">
          <div class="tour-panel-head">
            {block.scenarios.length > 1 &&
              block.scenarios.map((s, i) => (
                <button
                  type="button"
                  key={s.title || i}
                  class={!driving && i === scenario ? 'beh-chip on' : 'beh-chip'}
                  aria-pressed={!driving && i === scenario}
                  onClick={() => chooseScenario(i)}
                >
                  {s.title || `Scenario ${i + 1}`}
                </button>
              ))}
            {!sequence && (
              <button
                type="button"
                class={driving ? 'beh-chip on' : 'beh-chip'}
                aria-pressed={driving}
                title="Choose each move yourself"
                onClick={() => drive(!driving)}
              >
                Drive it
              </button>
            )}
          </div>
          <div class="tour-panel-note">
            <div class="beh-focus-title">{focus.title}</div>
            {focus.html
              .filter((h) => h !== '')
              .map((h) => (
                <div class="prose" key={h} {...html(h)} />
              ))}
            {driving && (
              <div class="beh-moves">
                {allowed.length === 0 ? (
                  <div class="muted">Nothing can happen from here: it ends.</div>
                ) : (
                  <>
                    <div class="muted" style={{ fontSize: '13px' }}>
                      What can happen now?
                    </div>
                    {allowed.map((edge) => (
                      <button
                        type="button"
                        key={edge.id}
                        class="btn"
                        onMouseEnter={() => setHover(edge.id)}
                        onMouseLeave={() => setHover(undefined)}
                        onClick={() => move(edge)}
                      >
                        {edge.label || `to ${nodeOf(edge.to)?.label ?? edge.to}`}
                      </button>
                    ))}
                  </>
                )}
                {moves.length > 0 && (
                  <button type="button" class="btn btn-quiet" onClick={() => drive(true)}>
                    Start again
                  </button>
                )}
              </div>
            )}
            {focus.code !== undefined && (
              <button
                type="button"
                class="btn"
                style={{ marginTop: '8px' }}
                aria-expanded={showCode}
                onClick={() => setShowCode(!showCode)}
              >
                {showCode ? 'Hide code' : 'Show code'}
              </button>
            )}
          </div>
          {showCode && focus.code !== undefined && (
            <div class="beh-code">
              <StopCode stop={focus.code} />
            </div>
          )}
        </aside>
      </div>
      {plays?.problem !== undefined && <div class="problem">{plays.problem}</div>}
      {!driving && (
        <div class="tour-nav">
          <button type="button" class="btn" disabled={at < 0} onClick={() => go(at - 1)}>
            Back
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={at >= steps.length - 1}
            onClick={() => go(at + 1)}
          >
            Next step
          </button>
          <button
            type="button"
            class="btn"
            aria-pressed={playing}
            disabled={steps.length === 0}
            onClick={togglePlay}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
          <div class="rail" aria-hidden="true">
            <div
              class="rail-fill"
              style={{ width: `${steps.length === 0 ? 0 : ((at + 1) / steps.length) * 100}%` }}
            />
          </div>
          <span class="muted" style={{ fontSize: '13px' }}>
            {at < 0 ? 'Start' : `Step ${at + 1} of ${steps.length}`}
          </span>
        </div>
      )}
    </section>
  );
}

interface Marking {
  hover: string | undefined;
  picked: string | undefined;
  onHover: (id: string | undefined) => void;
  onPick: (id: string) => void;
}

/** The first line's baseline, the lines centered in the shape. */
const firstLine = (node: BehaviourNode) =>
  node.y + node.height / 2 - ((node.lines?.length ?? 1) - 1) * 8.5 + 4.5;

/** Participants and lifelines; the scenario's messages, those passed drawn, the current one drawing. */
function SequenceSvg({
  block,
  steps,
  at,
  hover,
  picked,
  onHover,
  onPick,
}: { block: BehaviourBlock; steps: string[]; at: number } & Marking) {
  const centerX = (id: string) => {
    const node = block.nodes.find((n) => n.id === id);
    return node === undefined ? 0 : node.x + node.width / 2;
  };
  const now = block.edges.find((e) => e.id === steps[at]);
  // The call being made shows the callee's activation; its arrow stops at its edge.
  const activation = now !== undefined && now.from !== now.to && now.style !== 'reply';
  const ACTIVATION = 10;
  const pointsOf = (edge: BehaviourEdge, current: boolean) => {
    const a = edge.points[0];
    const b = edge.points.at(-1);
    if (!current || !activation || a === undefined || b === undefined || edge.points.length !== 2) {
      return edge.points;
    }
    const side = b.x > a.x ? -1 : 1;
    return [a, { x: b.x + (side * ACTIVATION) / 2, y: b.y }];
  };
  return (
    <>
      {block.nodes.map((node) => (
        // biome-ignore lint/a11y/noStaticElementInteractions: the steps are reached by the buttons below.
        <g
          key={node.id}
          class={`beh-node participant${now !== undefined && (now.from === node.id || now.to === node.id) ? ' involved' : ''}${picked === node.id ? ' picked' : ''}${hover === node.id ? ' hover' : ''}`}
          onMouseEnter={() => onHover(node.id)}
          onMouseLeave={() => onHover(undefined)}
          onClick={() => onPick(node.id)}
        >
          <line
            class="lifeline"
            x1={centerX(node.id)}
            y1={node.y + node.height}
            x2={centerX(node.id)}
            y2={block.height}
          />
          <rect x={node.x} y={node.y} width={node.width} height={node.height} rx="8" />
          <SvgLabel
            lines={node.lines ?? [node.label]}
            x={centerX(node.id)}
            y={firstLine(node)}
            max={node.width - 16}
            anchor="middle"
          />
        </g>
      ))}
      {now !== undefined && activation && (
        <rect
          class="activation"
          x={centerX(now.to) - ACTIVATION / 2}
          y={(now.points[0]?.y ?? 0) - 4}
          width={ACTIVATION}
          height="28"
          rx="2"
        />
      )}
      {steps.map((id, i) => {
        const edge = block.edges.find((e) => e.id === id);
        if (edge === undefined) return null;
        const a = edge.points[0];
        const b = edge.points.at(-1);
        const state = i < at ? 'done' : i === at ? 'now' : 'later';
        const mid =
          edge.from === edge.to
            ? { x: (a?.x ?? 0) + 50, y: (a?.y ?? 0) + 14 }
            : { x: ((a?.x ?? 0) + (b?.x ?? 0)) / 2, y: (a?.y ?? 0) - 7 };
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: as above.
          <g
            key={`${id}-${state}`}
            class={`beh-edge ${edge.style} ${state}${hover === id ? ' hover' : ''}`}
            onMouseEnter={() => onHover(id)}
            onMouseLeave={() => onHover(undefined)}
            onClick={() => onPick(id)}
          >
            <path class="hit" d={pathOf(edge.points)} />
            {/* A reply is dashed: it is drawn by revealing it, along a solid stroke. */}
            {edge.style === 'reply' && state === 'now' && (
              <mask
                id={`beh-reveal-${block.id}-${id}`}
                maskUnits="userSpaceOnUse"
                x={0}
                y={0}
                width={block.width}
                height={block.height}
              >
                <path class="reveal" d={pathOf(edge.points)} pathLength={1} />
              </mask>
            )}
            <path
              class="line"
              {...(edge.style === 'reply' && state === 'now'
                ? { mask: `url(#beh-reveal-${block.id}-${id})` }
                : {})}
              d={pathOf(pointsOf(edge, i === at))}
              // Drawn by its dash; a reply keeps its own dashes, in pixels.
              {...(edge.style === 'reply' ? {} : { pathLength: 1 })}
              marker-end={`url(#${edge.style === 'async' ? 'beh-open' : 'beh-arrow'}-${block.id})`}
            />
            <text x={mid.x} y={mid.y} text-anchor={edge.from === edge.to ? 'start' : 'middle'}>
              {i + 1}. {edge.label}
            </text>
          </g>
        );
      })}
    </>
  );
}

/** States or actions and the moves between them: where it stands lit, the way walked marked. */
function GraphSvg({
  block,
  standing,
  walked,
  visited,
  current,
  allowed,
  hover,
  picked,
  onHover,
  onPick,
}: {
  block: BehaviourBlock;
  standing: string | undefined;
  walked: Set<string>;
  visited: Set<string>;
  current: string | undefined;
  allowed: Set<string>;
} & Marking) {
  return (
    <>
      {block.edges.map((edge) => {
        const mid = edge.points[Math.floor(edge.points.length / 2)];
        const classes = ['beh-edge', 'move'];
        if (walked.has(edge.id)) classes.push('walked');
        if (current === edge.id) classes.push('now');
        if (allowed.has(edge.id)) classes.push('can');
        if (hover === edge.id || picked === edge.id) classes.push('hover');
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: the moves are buttons in the panel.
          <g
            key={edge.id}
            class={classes.join(' ')}
            onMouseEnter={() => onHover(edge.id)}
            onMouseLeave={() => onHover(undefined)}
            onClick={() => onPick(edge.id)}
          >
            <path class="hit" d={pathOf(edge.points)} />
            <path class="line" d={pathOf(edge.points)} marker-end={`url(#beh-arrow-${block.id})`} />
            {mid !== undefined && edge.label !== '' && (
              <text x={mid.x} y={mid.y - 5} text-anchor="middle">
                {edge.label}
              </text>
            )}
          </g>
        );
      })}
      {block.nodes.map((node) => {
        const classes = ['beh-node', node.shape];
        if (standing === node.id) classes.push('now');
        else if (visited.has(node.id)) classes.push('visited');
        if (hover === node.id || picked === node.id) classes.push('hover');
        const cx = node.x + node.width / 2;
        const cy = node.y + node.height / 2;
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: as above.
          <g
            key={node.id}
            class={classes.join(' ')}
            onMouseEnter={() => onHover(node.id)}
            onMouseLeave={() => onHover(undefined)}
            onClick={() => onPick(node.id)}
          >
            {node.shape === 'decision' ? (
              <polygon
                points={`${cx},${node.y} ${node.x + node.width},${cy} ${cx},${node.y + node.height} ${node.x},${cy}`}
              />
            ) : node.shape === 'start' ? (
              <circle class="dot" cx={cx} cy={cy} r={node.width / 2} />
            ) : node.shape === 'end' ? (
              <>
                <circle cx={cx} cy={cy} r={node.width / 2} />
                <circle class="dot" cx={cx} cy={cy} r={node.width / 2 - 5} />
              </>
            ) : (
              <rect
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                rx={node.shape === 'state' ? 20 : 8}
              />
            )}
            {node.shape !== 'start' && node.shape !== 'end' && (
              <SvgLabel
                lines={node.lines ?? [node.label]}
                x={cx}
                y={firstLine(node)}
                max={node.shape === 'decision' ? node.width * 0.6 : node.width - 16}
                anchor="middle"
              />
            )}
          </g>
        );
      })}
    </>
  );
}
