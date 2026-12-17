import type { Root, RootContent } from 'mdast';
import { toString as textOf } from 'mdast-util-to-string';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import type {
  Block,
  CheckBlock,
  CodeTourBlock,
  DialogueBlock,
  FindBlock,
  LessonView,
  QnaView,
  StepperBlock,
  TourStop,
  WidgetBlock,
} from '../shared/types.js';
import { AnchorProblem, findAnchor, resolveAnchor } from './anchors.js';
import { behaviour } from './behaviour.js';
import { buildDiagram, neighbourhood } from './diagram.js';
import { highlight, languageOf } from './highlight.js';
import type { Course, Lesson, Qna } from './load.js';
import { WIDGET_ID, widgetFiles, widgetVersion } from './widget.js';

type Directive = Extract<
  RootContent,
  { type: 'containerDirective' | 'leafDirective' | 'textDirective' }
>;

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkDirective);

const schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    span: [...(defaultSchema.attributes?.span ?? []), 'className', 'dataRef', 'dataFrom', 'title'],
  },
};

const toHtml = unified().use(remarkRehype).use(rehypeSanitize, schema).use(rehypeStringify);

/**
 * Turns the text directives of a tree into HTML: `:ref[label]{to=id}` names a
 * map entity (`.ref`, with its id); `:inferred[claim]{from="evidence"}` marks
 * a claim about intent that no one confirmed (`.inferred`, with its
 * evidence); any other is kept as its plain text.
 * Returns the ids named.
 */
function markRefs(tree: Root): string[] {
  const refs: string[] = [];
  visit(tree, 'textDirective', (node) => {
    const attributes = node.attributes ?? {};
    if (node.name === 'ref') {
      const id = attributes.to ?? attributes.id ?? textOf(node);
      if (id) refs.push(id);
      node.data = { hName: 'span', hProperties: { className: ['ref'], dataRef: id } };
    } else if (node.name === 'inferred') {
      const from = attributes.from ?? '';
      node.data = {
        hName: 'span',
        hProperties: {
          className: ['inferred'],
          dataFrom: from,
          title: from
            ? `Inferred, not confirmed by a maintainer. From: ${from}`
            : 'Inferred, not confirmed by a maintainer.',
        },
      };
    } else {
      node.data = { hName: 'span' };
      node.children = [
        { type: 'text', value: `:${node.name}${textOf(node) ? `[${textOf(node)}]` : ''}` },
      ];
    }
  });
  return refs;
}

function render(nodes: RootContent[]): { html: string; refs: string[] } {
  const tree: Root = { type: 'root', children: structuredClone(nodes) };
  const refs = markRefs(tree);
  const hast = toHtml.runSync(tree);
  return { html: String(toHtml.stringify(hast)), refs };
}

function labelOf(node: Directive): { label: string; rest: RootContent[] } {
  const children = 'children' in node ? (node.children as RootContent[]) : [];
  const first = children[0];
  if (first?.type === 'paragraph' && first.data?.directiveLabel === true) {
    return { label: textOf(first), rest: children.slice(1) };
  }
  if (node.type === 'leafDirective') return { label: textOf(node), rest: [] };
  return { label: '', rest: children };
}

const list = (value: string | null | undefined) =>
  (value ?? '').split(/[\s,]+/).filter((item) => item !== '');

interface PartDraft {
  from: string;
  to: string;
  note: RootContent[];
}

/** Splits a stop's content: its own note, then each `::part{from="…" to="…"}` and the note after it. */
function partsOf(note: RootContent[]): { own: RootContent[]; parts: PartDraft[] } {
  const own: RootContent[] = [];
  const parts: PartDraft[] = [];
  for (const node of note) {
    if (node.type === 'leafDirective' && node.name === 'part') {
      parts.push({ from: node.attributes?.from ?? '', to: node.attributes?.to ?? '', note: [] });
    } else {
      (parts.at(-1)?.note ?? own).push(node);
    }
  }
  return { own, parts };
}

/**
 * Finds a part in a stop's lines: the first line holding `from`, after the
 * part before it if it can, then the next line holding `to` (none: that
 * line alone). Lines count from 1. Undefined when its text is gone.
 */
export function findPart(
  lines: string[],
  from: string,
  to = '',
  after = 0,
): { from: number; to: number } | undefined {
  if (from.trim() === '') return undefined;
  const start = (since: number) => lines.findIndex((line, i) => i >= since && line.includes(from));
  let first = start(after);
  if (first < 0) first = start(0);
  if (first < 0) return undefined;
  if (to.trim() === '') return { from: first + 1, to: first + 1 };
  const last = lines.findIndex((line, i) => i >= first && line.includes(to));
  return last < 0 ? undefined : { from: first + 1, to: last + 1 };
}

const partName = (part: PartDraft) =>
  part.to === '' ? `"${part.from}"` : `"${part.from}" … "${part.to}"`;

async function stopOf(
  course: Course,
  ref: string,
  note: RootContent[],
  /** `parts=none`: the author chose to explain the stop as a whole. */
  whole = false,
): Promise<TourStop> {
  const { own, parts } = partsOf(note);
  const noteHtml = own.length > 0 ? render(own).html : '';
  try {
    const anchor = findAnchor(course, ref);
    const code = await resolveAnchor(course, anchor);
    const stop: TourStop = {
      anchor: ref,
      repo: code.repo.name,
      path: code.path,
      startLine: code.start,
      html: await highlight(code.lines.join('\n'), languageOf(code.path)),
      source: code.source,
      noteHtml,
      code: code.lines.join('\n'),
      truncated: code.truncated,
    };
    if (code.commit !== undefined) stop.commit = code.commit;
    if (whole && parts.length === 0) stop.parts = [];
    if (parts.length > 0) {
      stop.parts = [];
      let after = 0;
      for (const part of parts) {
        const found = findPart(code.lines, part.from, part.to, after);
        if (found === undefined) {
          stop.lost = [...(stop.lost ?? []), partName(part)];
          continue;
        }
        after = found.to;
        stop.parts.push({ ...found, noteHtml: render(part.note).html });
      }
    }
    return stop;
  } catch (error) {
    if (!(error instanceof AnchorProblem)) throw error;
    return {
      anchor: ref,
      repo: '',
      path: '',
      startLine: 1,
      html: '',
      source: 'live',
      noteHtml,
      code: '',
      truncated: false,
      problem: error.message,
    };
  }
}

/**
 * `:::code-tour{anchor=entity#name}` with its note as content, or a tour of
 * several stops, each `::stop{anchor=…}` followed by its note.
 */
async function codeTour(course: Course, node: Directive, id: string): Promise<CodeTourBlock> {
  const { label, rest } = labelOf(node);
  const attributes = node.attributes ?? {};
  const stops: TourStop[] = [];
  const own = attributes.anchor;
  if (own) {
    stops.push(await stopOf(course, own, rest, attributes.parts === 'none'));
  } else {
    let current: { ref: string; note: RootContent[]; whole: boolean } | undefined;
    for (const child of rest) {
      if (child.type === 'leafDirective' && child.name === 'stop') {
        if (current !== undefined)
          stops.push(await stopOf(course, current.ref, current.note, current.whole));
        current = {
          ref: child.attributes?.anchor ?? '',
          note: [],
          whole: child.attributes?.parts === 'none',
        };
      } else {
        current?.note.push(child);
      }
    }
    if (current !== undefined)
      stops.push(await stopOf(course, current.ref, current.note, current.whole));
  }
  return { kind: 'code-tour', id, title: label || attributes.title || '', stops };
}

/** HTML of nodes, without the paragraph around it when there is only one. */
function inline(nodes: RootContent[], refs: string[]): string {
  const out = render(nodes);
  refs.push(...out.refs);
  const single = /^<p>([\s\S]*)<\/p>$/.exec(out.html.trim());
  return single !== null && !single[1]?.includes('<p>') ? (single[1] ?? '') : out.html;
}

/** A flow over time: its steps, written like a code tour's stops, on the map's diagram. */
async function stepper(course: Course, node: Directive, id: string): Promise<StepperBlock> {
  const { label, rest } = labelOf(node);
  const attributes = node.attributes ?? {};
  const written: { at: string; anchor?: string; note: RootContent[] }[] = [];
  for (const child of rest) {
    if (child.type === 'leafDirective' && child.name === 'step') {
      const step: { at: string; anchor?: string; note: RootContent[] } = {
        at: child.attributes?.at ?? '',
        note: [],
      };
      if (child.attributes?.anchor) step.anchor = child.attributes.anchor;
      written.push(step);
    } else {
      written.at(-1)?.note.push(child);
    }
  }
  const ids = [...new Set(written.map((step) => step.at).filter((at) => at !== ''))];
  const flow = attributes.flow;
  if (flow && course.entities.has(flow)) {
    for (const other of neighbourhood(course, flow, 1)) if (!ids.includes(other)) ids.push(other);
  }
  const request: Parameters<typeof buildDiagram>[1] = { id: `${id}-diagram`, title: '', ids };
  if (attributes.direction === 'TB') request.direction = 'TB';
  const diagram = buildDiagram(course, request);
  const steps: StepperBlock['steps'] = [];
  for (const step of written) {
    const shown: StepperBlock['steps'][number] = { at: step.at, noteHtml: render(step.note).html };
    if (!course.entities.has(step.at)) shown.problem = `No map entity ${step.at || '(none)'}.`;
    if (step.anchor !== undefined) shown.code = await stopOf(course, step.anchor, []);
    steps.push(shown);
  }
  return { kind: 'stepper', id, title: label || attributes.title || '', diagram, steps };
}

/** A predict or a self-check: a list of choices, an order, or pairs, then what to reveal. */
function check(node: Directive, id: string): CheckBlock {
  const kind = node.name === 'predict' ? 'predict' : 'self-check';
  const attributes = node.attributes ?? {};
  const mode =
    attributes.kind === 'order' ? 'order' : attributes.kind === 'match' ? 'match' : 'choice';
  const children = 'children' in node ? (node.children as RootContent[]) : [];
  const refs: string[] = [];
  const first = children[0];
  const labelled = first?.type === 'paragraph' && first.data?.directiveLabel === true;
  const titleHtml = labelled ? inline([{ ...first, data: {} }], refs) : '';
  const rest = labelled ? children.slice(1) : children;
  const list = rest.find((child) => child.type === 'list');
  const block: CheckBlock = {
    kind,
    mode,
    id,
    titleHtml,
    choices: [],
    items: [],
    pairs: [],
    revealHtml: '',
    text: '',
    refs,
  };
  const reveal = render(rest.filter((child) => child !== list));
  block.revealHtml = reveal.html;
  refs.push(...reveal.refs);
  const lines = [labelled ? textOf(first) : ''];
  for (const item of list?.type === 'list' ? list.children : []) {
    const body = item.children.filter((child) => child.type !== 'blockquote');
    const quote = item.children.filter((child) => child.type === 'blockquote');
    if (mode === 'choice') {
      block.choices.push({
        html: inline(body, refs),
        right: item.checked === true,
        explainHtml: render(quote.flatMap((q) => (q.type === 'blockquote' ? q.children : []))).html,
      });
      lines.push(
        `- ${item.checked === true ? '(right) ' : ''}${textOf({ type: 'root', children: body })}`,
      );
    } else if (mode === 'order') {
      block.items.push(inline(body, refs));
      lines.push(`${block.items.length}. ${textOf({ type: 'root', children: body })}`);
    } else {
      const html = inline(body, refs);
      const at = html.indexOf(' :: ');
      if (at < 0) {
        block.problem = 'A pair to match has no ` :: ` between its two sides.';
      } else {
        block.pairs.push({ left: html.slice(0, at), right: html.slice(at + 4) });
      }
      lines.push(`- ${textOf({ type: 'root', children: body })}`);
    }
  }
  if (list === undefined) block.problem = 'It has no list of choices, items or pairs.';
  else if (mode === 'choice' && !block.choices.some((choice) => choice.right)) {
    block.problem = 'No choice is marked right with `[x]`.';
  }
  block.text = lines.filter((line) => line !== '').join('\n');
  block.refs = [...new Set(refs)];
  return block;
}

/** The title of a container directive, as inline HTML, and the rest of its content. */
function titled(
  node: Directive,
  refs: string[],
): { titleHtml: string; title: string; rest: RootContent[] } {
  const children = 'children' in node ? (node.children as RootContent[]) : [];
  const first = children[0];
  const labelled = first?.type === 'paragraph' && first.data?.directiveLabel === true;
  return {
    titleHtml: labelled ? inline([{ ...first, data: {} }], refs) : '',
    title: labelled ? textOf(first) : '',
    rest: labelled ? children.slice(1) : children,
  };
}

/** "Find where X happens": the place it asks for, shown only on "Show me", and what to reveal. */
async function findInCode(course: Course, node: Directive, id: string): Promise<FindBlock> {
  const refs: string[] = [];
  const { titleHtml, title, rest } = titled(node, refs);
  const reveal = render(rest);
  refs.push(...reveal.refs);
  const block: FindBlock = {
    kind: 'find-in-code',
    id,
    titleHtml,
    revealHtml: reveal.html,
    text: '',
    refs: [],
  };
  const where = node.attributes?.answer;
  if (!where) {
    block.problem = 'It names no place to find: add `{answer=entity#name}`.';
  } else {
    block.answer = await stopOf(course, where, []);
    if (block.answer.problem !== undefined) block.problem = block.answer.problem;
  }
  const answer = block.answer;
  const lines = [`The task: ${title}`];
  if (answer !== undefined && answer.problem === undefined) {
    const count = answer.html.split('\n').length;
    lines.push(
      `The place it asks for: ${answer.repo}/${answer.path}, lines ${answer.startLine}-${answer.startLine + count - 1} (${where}).`,
    );
  }
  const shown = textOf({ type: 'root', children: rest });
  if (shown !== '') lines.push(`What the lesson reveals once found: ${shown}`);
  block.text = lines.join('\n');
  block.refs = [...new Set(refs)];
  return block;
}

/** The way into an outcome's dialogue: its title and an introduction. */
function dialogue(course: Course, node: Directive, id: string): DialogueBlock {
  const { title, rest } = titled(node, []);
  const outcome = node.attributes?.outcome ?? '';
  const known = course.outcomes.get(outcome);
  const block: DialogueBlock = {
    kind: 'dialogue',
    id,
    outcome,
    outcomeTitle: known?.title ?? outcome,
    title: title || 'Talk it through',
    introHtml: render(rest).html,
  };
  if (known === undefined)
    block.problem = `No outcome ${outcome || '(none)'}: add \`{outcome=…}\`.`;
  else if (known.evidence === '') {
    block.problem = `The outcome ${outcome} has no \`## Evidence\`: the dialogue has no target.`;
  }
  return block;
}

/** A custom widget: its page, the JSON it starts from, and what the lesson says of it. */
async function widget(course: Course, node: Directive, id: string): Promise<WidgetBlock> {
  const refs: string[] = [];
  const { titleHtml, title, rest } = titled(node, refs);
  const name = node.attributes?.id ?? '';
  const json = rest.find((child) => child.type === 'code' && (child.lang ?? 'json') === 'json');
  const caption = render(rest.filter((child) => child !== json));
  refs.push(...caption.refs);
  const block: WidgetBlock = {
    kind: 'widget',
    id,
    widget: name,
    title,
    titleHtml,
    src: '',
    data: null,
    captionHtml: caption.html,
    text: '',
    refs: [],
  };
  if (json?.type === 'code' && json.value.trim() !== '') {
    try {
      block.data = JSON.parse(json.value);
    } catch (error) {
      block.problem = `Its data is not valid JSON: ${(error as Error).message}.`;
    }
  }
  if (!WIDGET_ID.test(name)) {
    block.problem = 'It names no widget: add `{id=<folder under drillme/widgets/>}`.';
  } else {
    const files = await widgetFiles(course.folder, name);
    if (!files.includes('index.html')) {
      block.problem = `No widget page drillme/widgets/${name}/index.html.`;
    } else {
      block.src = `/widgets/${name}/index.html?v=${await widgetVersion(course.folder, name)}`;
    }
  }
  const said = textOf({ type: 'root', children: rest.filter((child) => child !== json) });
  block.text = [
    `An interactive widget: ${title || name}.`,
    said === '' ? '' : `What the lesson says of it: ${said}`,
    block.data === null ? '' : `It starts from: ${JSON.stringify(block.data).slice(0, 1500)}`,
  ]
    .filter(Boolean)
    .join('\n');
  block.refs = [...new Set(refs)];
  return block;
}

/** Markdown from the agent or a QnA file, as safe HTML. */
export function renderMarkdown(markdown: string): string {
  return render(parser.parse(markdown).children).html;
}

export function renderQna(qna: Qna): QnaView {
  return {
    id: qna.id,
    question: qna.question,
    answerHtml: render(parser.parse(qna.body).children).html,
    refs: qna.refs,
  };
}

/** The reviewed QnA of a lesson: those that share a reference with it. */
export function qnaOf(course: Course, lesson: Lesson): Qna[] {
  const refs = new Set([lesson.id, ...lesson.refs, ...lesson.outcomes]);
  return course.qna.filter((qna) => qna.refs.some((ref) => refs.has(ref)));
}

/** Renders a lesson for the page: its blocks, with code read live and diagrams laid out. */
export async function renderLesson(course: Course, lesson: Lesson): Promise<LessonView> {
  const tree = parser.parse(lesson.body);
  const blocks: Block[] = [];
  const nextId = () => `b${blocks.length + 1}`;
  let skippedTitle = false;

  for (const node of tree.children) {
    switch (node.type) {
      case 'heading': {
        const text = textOf(node);
        if (!skippedTitle && blocks.length === 0 && text === lesson.title) {
          skippedTitle = true;
          break;
        }
        const { html } = render(node.children as RootContent[]);
        blocks.push({ kind: 'heading', id: nextId(), depth: Math.max(2, node.depth), html, text });
        break;
      }
      case 'code': {
        const html = await highlight(node.value, node.lang ?? 'text');
        blocks.push({ kind: 'code', id: nextId(), html });
        break;
      }
      case 'containerDirective':
      case 'leafDirective': {
        const attributes = node.attributes ?? {};
        if (node.name === 'diagram') {
          const request: Parameters<typeof buildDiagram>[1] = {
            id: nextId(),
            title: labelOf(node).label || attributes.title || '',
            ids: list(attributes.ids),
          };
          if (attributes.around) request.around = attributes.around;
          if (attributes.depth) request.depth = Number(attributes.depth) || 1;
          if (attributes.direction === 'TB') request.direction = 'TB';
          if (attributes.highlight) request.highlight = list(attributes.highlight);
          blocks.push(buildDiagram(course, request));
        } else if (node.name === 'code-tour') {
          blocks.push(await codeTour(course, node, nextId()));
        } else if (node.name === 'sequence' || node.name === 'states' || node.name === 'activity') {
          const { label, rest } = labelOf(node);
          blocks.push(
            await behaviour(course, node.name, nextId(), label || attributes.title || '', rest, {
              render: (nodes) => render(nodes).html,
              code: (anchor) => stopOf(course, anchor, []),
            }),
          );
        } else if (node.name === 'stepper') {
          blocks.push(await stepper(course, node, nextId()));
        } else if (node.name === 'predict' || node.name === 'self-check') {
          blocks.push(check(node, nextId()));
        } else if (node.name === 'find-in-code') {
          blocks.push(await findInCode(course, node, nextId()));
        } else if (node.name === 'dialogue') {
          blocks.push(dialogue(course, node, nextId()));
        } else if (node.name === 'widget') {
          blocks.push(await widget(course, node, nextId()));
        } else {
          blocks.push({ kind: 'unsupported', id: nextId(), name: node.name });
        }
        break;
      }
      case 'html':
      case 'definition':
      case 'yaml':
        break;
      default: {
        const { html, refs } = render([node]);
        blocks.push({ kind: 'prose', id: nextId(), html, text: textOf(node), refs });
      }
    }
  }

  const meta = metaOf(course, lesson);
  return {
    meta,
    outcomes: lesson.outcomes.flatMap((id) => {
      const outcome = course.outcomes.get(id);
      return outcome === undefined ? [] : [{ id, title: outcome.title }];
    }),
    blocks,
    qna: qnaOf(course, lesson).map(renderQna),
  };
}

/** The repositories a lesson's references anchor into. */
function reposOf(course: Course, refs: string[]): string[] {
  const repos = new Set<string>();
  for (const ref of refs) {
    for (const anchor of Object.values(course.entities.get(ref)?.anchors ?? {})) {
      repos.add(anchor.repo ?? course.state.repos[0]?.name ?? '');
    }
  }
  repos.delete('');
  return [...repos];
}

export function metaOf(course: Course, lesson: Lesson) {
  const meta: LessonView['meta'] = {
    id: lesson.id,
    title: lesson.title,
    outcomes: lesson.outcomes,
    refs: lesson.refs,
    status: 'ready',
    version: lesson.version,
    repos: reposOf(course, lesson.refs),
  };
  if (lesson.minutes !== undefined) meta.minutes = lesson.minutes;
  if (lesson.changes.length > 0) meta.changes = lesson.changes;
  return meta;
}
