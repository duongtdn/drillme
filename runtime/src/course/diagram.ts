import dagre from '@dagrejs/dagre';
import type { DiagramBlock } from '../shared/types.js';
import type { Course } from './load.js';
import { linesWidth, textWidth, wrapText } from './text.js';

const NODE_HEIGHT = 56;

export interface DiagramRequest {
  id: string;
  title: string;
  /** The entities to draw. */
  ids: string[];
  /** Or an entity and its neighbours, `depth` relations away. */
  around?: string;
  depth?: number;
  direction?: 'LR' | 'TB';
  /** The entities to mark: where the lesson sits on the picture. */
  highlight?: string[];
}

export function neighbourhood(course: Course, start: string, depth: number): string[] {
  const found = new Set([start]);
  let frontier = [start];
  for (let step = 0; step < depth; step += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      const out = course.entities.get(id)?.relates.map((relation) => relation.to) ?? [];
      const into = [...course.entities.values()]
        .filter((entity) => entity.relates.some((relation) => relation.to === id))
        .map((entity) => entity.id);
      for (const other of [...out, ...into]) {
        if (!found.has(other) && course.entities.has(other)) {
          found.add(other);
          next.push(other);
        }
      }
    }
    frontier = next;
  }
  return [...found];
}

/**
 * Lays out a static diagram of map entities and their `relates`, drawn by
 * the page. The layout is computed here, once, so the page only draws.
 */
export function buildDiagram(course: Course, request: DiagramRequest): DiagramBlock {
  const ids =
    request.around === undefined
      ? request.ids
      : neighbourhood(course, request.around, request.depth ?? 1);
  const missing = ids.filter((id) => !course.entities.has(id));
  const present = ids.filter((id) => course.entities.has(id));
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({
    rankdir: request.direction ?? 'LR',
    nodesep: 28,
    ranksep: 72,
    edgesep: 16,
    marginx: 8,
    marginy: 8,
  });
  graph.setDefaultEdgeLabel(() => ({}));
  const labels = new Map<string, string[]>();
  for (const id of present) {
    const entity = course.entities.get(id);
    const lines = wrapText(entity?.title ?? id, 260 - 28, 14, true);
    labels.set(id, lines);
    const width = Math.max(120, linesWidth(lines, 14, true) + 28);
    graph.setNode(id, { width, height: NODE_HEIGHT + (lines.length - 1) * 18 });
  }
  const edges: { from: string; to: string; label: string; name: string }[] = [];
  for (const id of present) {
    for (const [index, relation] of (course.entities.get(id)?.relates ?? []).entries()) {
      if (!present.includes(relation.to)) continue;
      const name = `${id}->${relation.to}#${index}`;
      const labelWidth = textWidth(relation.relation, 12);
      graph.setEdge(
        id,
        relation.to,
        { label: relation.relation, width: labelWidth, height: 18, labelpos: 'c' },
        name,
      );
      edges.push({ from: id, to: relation.to, label: relation.relation, name });
    }
  }
  dagre.layout(graph);
  const size = graph.graph();
  const block: DiagramBlock = {
    kind: 'diagram',
    id: request.id,
    title: request.title,
    width: Math.ceil(size.width ?? 0),
    height: Math.ceil(size.height ?? 0),
    nodes: present.map((id) => {
      const node = graph.node(id);
      const entity = course.entities.get(id);
      return {
        id,
        label: entity?.title ?? id,
        lines: labels.get(id) ?? [entity?.title ?? id],
        kind: entity?.kind ?? '',
        x: node.x - node.width / 2,
        y: node.y - node.height / 2,
        width: node.width,
        height: node.height,
      };
    }),
    edges: edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      label: edge.label,
      points: (graph.edge(edge.from, edge.to, edge.name)?.points ?? []).map(
        ({ x, y }: { x: number; y: number }) => ({ x, y }),
      ),
    })),
  };
  const highlight = request.highlight ?? [];
  if (highlight.length > 0) block.highlight = highlight.filter((id) => present.includes(id));
  const outside = highlight.filter((id) => !present.includes(id));
  if (missing.length > 0) block.problem = `Not in the map: ${missing.join(', ')}.`;
  else if (outside.length > 0) {
    block.problem = `To mark, but not drawn: ${outside.join(', ')}.`;
  }
  return block;
}
