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
import type { Block, CodeTourBlock, LessonView, QnaView, TourStop } from '../shared/types.js';
import { AnchorProblem, findAnchor, resolveAnchor } from './anchors.js';
import { buildDiagram } from './diagram.js';
import { highlight, languageOf } from './highlight.js';
import type { Course, Lesson, Qna } from './load.js';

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

async function stopOf(course: Course, ref: string, note: RootContent[]): Promise<TourStop> {
  const noteHtml = note.length > 0 ? render(note).html : '';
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
      truncated: code.truncated,
    };
    if (code.commit !== undefined) stop.commit = code.commit;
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
    stops.push(await stopOf(course, own, rest));
  } else {
    let current: { ref: string; note: RootContent[] } | undefined;
    for (const child of rest) {
      if (child.type === 'leafDirective' && child.name === 'stop') {
        if (current !== undefined) stops.push(await stopOf(course, current.ref, current.note));
        current = { ref: child.attributes?.anchor ?? '', note: [] };
      } else {
        current?.note.push(child);
      }
    }
    if (current !== undefined) stops.push(await stopOf(course, current.ref, current.note));
  }
  return { kind: 'code-tour', id, title: label || attributes.title || '', stops };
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
          blocks.push(buildDiagram(course, request));
        } else if (node.name === 'code-tour') {
          blocks.push(await codeTour(course, node, nextId()));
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
  return meta;
}
