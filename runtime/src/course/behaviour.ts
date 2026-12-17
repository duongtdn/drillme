import dagre from '@dagrejs/dagre';
import type { RootContent } from 'mdast';
import { toString as textOf } from 'mdast-util-to-string';
import type {
  BehaviourBlock,
  BehaviourEdge,
  BehaviourKind,
  BehaviourNode,
  BehaviourScenario,
  TourStop,
} from '../shared/types.js';
import type { Course } from './load.js';
import { linesWidth, textWidth, wrapText } from './text.js';

/** What the lesson's renderer lends: Markdown to HTML, and an anchor's code. */
export interface BehaviourTools {
  render(nodes: RootContent[]): string;
  code(anchor: string): Promise<TourStop>;
}

/** Labels: 13px, a line every 17px. */
const SIZE = 13;
const LINE = 17;

/** One directive as written: its name, label, attributes, and the note after it. */
interface Element {
  name: string;
  label: string;
  attributes: Record<string, string>;
  note: RootContent[];
}

/** The elements of a diagram: each leaf directive and the Markdown after it. */
function elementsOf(children: RootContent[]): { intro: RootContent[]; elements: Element[] } {
  const intro: RootContent[] = [];
  const elements: Element[] = [];
  for (const child of children) {
    if (child.type === 'leafDirective') {
      const attributes: Record<string, string> = {};
      for (const [key, value] of Object.entries(child.attributes ?? {})) {
        if (typeof value === 'string') attributes[key] = value;
      }
      const label = textOf(child).trim();
      elements.push({ name: child.name, label, attributes, note: [] });
    } else {
      (elements.at(-1)?.note ?? intro).push(child);
    }
  }
  return { intro, elements };
}

const NODE_NAMES: Record<BehaviourKind, Record<string, BehaviourNode['shape']>> = {
  sequence: { participant: 'participant' },
  states: { state: 'state' },
  activity: { do: 'action', decide: 'decision', start: 'start', end: 'end' },
};

const EDGE_NAMES: Record<BehaviourKind, Record<string, BehaviourEdge['style']>> = {
  sequence: { msg: 'call', reply: 'reply' },
  states: { go: 'move' },
  activity: { flow: 'move' },
};

/**
 * A sequence, state or activity diagram from its directives: the nodes
 * (participants, states, actions), the edges (messages, transitions,
 * flows), each with its note and maybe its code, and the scenarios to play.
 * Laid out here, once; the page draws, plays and lets the reader drive it.
 */
export async function behaviour(
  course: Course,
  kind: BehaviourKind,
  id: string,
  title: string,
  children: RootContent[],
  tools: BehaviourTools,
): Promise<BehaviourBlock> {
  const { elements } = elementsOf(children);
  const problems: string[] = [];
  const nodes: BehaviourNode[] = [];
  const edges: BehaviourEdge[] = [];
  const scenarios: (BehaviourScenario & { path?: string[] })[] = [];

  const nodeOf = async (element: Element, shape: BehaviourNode['shape'], given?: string) => {
    const nodeId = given ?? element.attributes.id ?? element.label;
    const entity = course.entities.get(nodeId);
    if (nodeId.includes('.') && entity === undefined) problems.push(`Not in the map: ${nodeId}.`);
    const node: BehaviourNode = {
      id: nodeId,
      label: element.label || entity?.title || nodeId,
      lines: [],
      shape,
      noteHtml: tools.render(element.note),
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    };
    if (entity !== undefined) node.entity = nodeId;
    if (element.attributes.anchor) node.code = await tools.code(element.attributes.anchor);
    return node;
  };

  for (const element of elements) {
    const shape = NODE_NAMES[kind][element.name];
    const style = EDGE_NAMES[kind][element.name];
    if (shape !== undefined) {
      const node = await nodeOf(element, shape);
      if (nodes.some((n) => n.id === node.id)) problems.push(`Declared twice: ${node.id}.`);
      else nodes.push(node);
    } else if (style !== undefined) {
      const from = element.attributes.from ?? '';
      const to = element.attributes.to ?? '';
      const edge: BehaviourEdge = {
        id: `e${edges.length + 1}`,
        from,
        to,
        label: element.label,
        style: style === 'call' && element.attributes.async !== undefined ? 'async' : style,
        noteHtml: tools.render(element.note),
        points: [],
      };
      if (element.attributes.anchor) edge.code = await tools.code(element.attributes.anchor);
      edges.push(edge);
      if (kind === 'sequence') {
        if (scenarios.length === 0)
          scenarios.push({ title: '', noteHtml: '', start: from, steps: [] });
        const scenario = scenarios.at(-1) as BehaviourScenario;
        if (scenario.steps.length === 0) scenario.start = from;
        scenario.steps.push(edge.id);
        // A participant named by a message only is drawn too.
        for (const end of [from, to]) {
          if (end !== '' && !nodes.some((n) => n.id === end)) {
            nodes.push(
              await nodeOf({ name: '', label: '', attributes: {}, note: [] }, 'participant', end),
            );
          }
        }
      }
    } else if (element.name === 'scenario') {
      const path = (element.attributes.path ?? '').split(/[\s,]+/).filter(Boolean);
      scenarios.push({
        title: element.label,
        noteHtml: tools.render(element.note),
        start: path[0] ?? '',
        steps: [],
        ...(kind === 'sequence' ? {} : { path }),
      });
    } else {
      problems.push(`Not part of a ${kind} diagram: ::${element.name}.`);
    }
  }

  const known = new Set(nodes.map((n) => n.id));
  for (const edge of edges) {
    for (const end of [edge.from, edge.to]) {
      if (end === '') problems.push(`"${edge.label || edge.id}" needs from= and to=.`);
      else if (!known.has(end))
        problems.push(`"${edge.label || edge.id}" goes to ${end}, which is not declared.`);
    }
  }

  // A scenario of a state or activity diagram is a path of nodes: walk it by the edges declared.
  for (const scenario of scenarios) {
    const path = scenario.path;
    delete scenario.path;
    if (path === undefined) continue;
    if (path.length < 2) {
      scenario.problem = 'Its path needs two steps or more (path="a b c").';
      continue;
    }
    for (let i = 1; i < path.length; i++) {
      const from = path[i - 1] as string;
      const to = path[i] as string;
      const edge = edges.find((e) => e.from === from && e.to === to);
      if (edge === undefined) {
        scenario.problem = `No ${kind === 'states' ? 'transition' : 'flow'} from ${from} to ${to}.`;
        break;
      }
      scenario.steps.push(edge.id);
    }
  }
  if (nodes.length === 0) problems.push('It draws nothing.');
  if (scenarios.length === 0 || scenarios.every((s) => s.steps.length === 0)) {
    problems.push(
      kind === 'sequence'
        ? 'It has no message.'
        : 'It has no scenario: ::scenario[…]{path="a b c"}.',
    );
  }

  const size =
    kind === 'sequence' ? laySequence(nodes, edges, scenarios) : layGraph(kind, nodes, edges);
  return { kind, id, title, nodes, edges, scenarios, ...size, problems: [...new Set(problems)] };
}

const COLUMN = 180;
const HEAD = 44;
const ROW = 52;

/** Participants side by side, a lifeline each; each scenario's messages one row each, from the top. */
function laySequence(
  nodes: BehaviourNode[],
  edges: BehaviourEdge[],
  scenarios: BehaviourScenario[],
): { width: number; height: number } {
  // Every head as tall as the tallest, so the lifelines start level.
  for (const node of nodes) {
    node.lines = wrapText(node.label, COLUMN - 16 - 24, SIZE, true);
    node.width = Math.max(96, linesWidth(node.lines, SIZE, true) + 24);
  }
  const head = Math.max(HEAD, ...nodes.map((n) => n.lines.length * LINE + 20));
  nodes.forEach((node, i) => {
    node.height = head;
    node.x = i * COLUMN + (COLUMN - node.width) / 2;
    node.y = 0;
  });
  const center = (id: string) => {
    const node = nodes.find((n) => n.id === id);
    return node === undefined ? 0 : node.x + node.width / 2;
  };
  let rows = 0;
  for (const scenario of scenarios) {
    scenario.steps.forEach((step, row) => {
      const edge = edges.find((e) => e.id === step);
      if (edge === undefined) return;
      const y = head + 36 + row * ROW;
      const a = center(edge.from);
      const b = center(edge.to);
      edge.points =
        edge.from === edge.to
          ? [
              { x: a, y: y - 10 },
              { x: a + 44, y: y - 10 },
              { x: a + 44, y: y + 10 },
              { x: a, y: y + 10 },
            ]
          : [
              { x: a, y },
              { x: b, y },
            ];
    });
    rows = Math.max(rows, scenario.steps.length);
  }
  return { width: Math.max(1, nodes.length) * COLUMN, height: head + 36 + rows * ROW + 8 };
}

/** States and actions laid out by dagre, the edges routed between them. */
function layGraph(
  kind: BehaviourKind,
  nodes: BehaviourNode[],
  edges: BehaviourEdge[],
): { width: number; height: number } {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({
    rankdir: kind === 'states' ? 'LR' : 'TB',
    nodesep: 36,
    ranksep: kind === 'states' ? 90 : 48,
    edgesep: 20,
    marginx: 12,
    marginy: 12,
  });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of nodes) {
    if (node.shape === 'start' || node.shape === 'end') {
      node.width = 22;
      node.height = 22;
    } else if (node.shape === 'decision') {
      // The text's box fits inside the diamond: across/width + down/height <= 1.
      node.lines = wrapText(node.label, 170, SIZE, true);
      const across = linesWidth(node.lines, SIZE, true);
      const down = node.lines.length * LINE;
      node.height = Math.max(64, down * 2 + 16);
      node.width = Math.max(110, across / (1 - down / node.height) + 20);
    } else {
      node.lines = wrapText(node.label, 240 - 28, SIZE, true);
      node.width = Math.max(100, linesWidth(node.lines, SIZE, true) + 28);
      node.height = Math.max(44, node.lines.length * LINE + 20);
    }
    graph.setNode(node.id, { width: node.width, height: node.height });
  }
  const known = new Set(nodes.map((n) => n.id));
  for (const edge of edges) {
    // A move back to the same state is drawn as a loop over it, after the layout.
    if (!known.has(edge.from) || !known.has(edge.to) || edge.from === edge.to) continue;
    graph.setEdge(
      edge.from,
      edge.to,
      { label: edge.label, width: textWidth(edge.label, 12), height: 18, labelpos: 'c' },
      edge.id,
    );
  }
  dagre.layout(graph);
  for (const node of nodes) {
    const laid = graph.node(node.id);
    node.x = laid.x - node.width / 2;
    node.y = laid.y - node.height / 2;
  }
  for (const edge of edges) {
    if (edge.from === edge.to) {
      const node = nodes.find((n) => n.id === edge.from);
      if (node === undefined) continue;
      const right = node.x + node.width;
      edge.points = [
        { x: right - 18, y: node.y },
        { x: right - 4, y: node.y - 30 },
        { x: right + 30, y: node.y - 18 },
        { x: right, y: node.y + 12 },
      ];
      continue;
    }
    const laid =
      known.has(edge.from) && known.has(edge.to)
        ? graph.edge(edge.from, edge.to, edge.id)
        : undefined;
    edge.points = (laid?.points ?? []).map(({ x, y }: { x: number; y: number }) => ({ x, y }));
  }
  // Room for the loops, which dagre did not lay out.
  const size = graph.graph();
  const loops = edges.some((e) => e.from === e.to);
  if (loops) {
    for (const node of nodes) node.y += 36;
    for (const edge of edges) for (const point of edge.points) point.y += 36;
  }
  return {
    width: Math.ceil((size.width ?? 0) + (loops ? 40 : 0)),
    height: Math.ceil((size.height ?? 0) + (loops ? 36 : 0)),
  };
}
