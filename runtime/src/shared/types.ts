// What the server sends the web. Shared by both sides: types only.

export type Mode = 'team' | 'solo';

export interface RepoView {
  name: string;
  /** A repository the course reads but the learner is not expected to change. */
  readOnly: boolean;
}

export type LessonStatus = 'ready' | 'preparing';

export interface LessonMeta {
  id: string;
  title: string;
  outcomes: string[];
  refs: string[];
  status: LessonStatus;
  /** Content hash: progress keeps the one read, to tell a lesson changed since. */
  version?: string;
  minutes?: number;
  repos: string[];
  /** What changed for a learner, newest first, as update wrote it. */
  changes?: { at: string; what: string }[];
}

export interface OutcomeView {
  id: string;
  title: string;
}

export interface GroupView {
  title: string;
  lessons: string[];
}

export interface TrackView {
  id: string;
  title: string;
  for: string;
  outcomes: OutcomeView[];
  groups: GroupView[];
  minutes?: number;
}

export interface CourseView {
  format: number;
  mode: Mode;
  project: string;
  title: string;
  summary: string;
  repos: RepoView[];
  updatedAt?: string;
  /** The commit of the build, per repository, as `state.json` records it. */
  builtFrom: Record<string, string>;
  tracks: TrackView[];
  lessons: Record<string, LessonMeta>;
  /** The lesson being written now, when a build runs. */
  building?: string;
  /** Commits each repository moved since the build, when it did. */
  behind?: Record<string, number>;
}

export interface QnaView {
  id: string;
  question: string;
  answerHtml: string;
  refs: string[];
}

export interface ProseBlock {
  kind: 'prose';
  id: string;
  html: string;
  text: string;
  refs: string[];
}

export interface HeadingBlock {
  kind: 'heading';
  id: string;
  depth: number;
  html: string;
  text: string;
}

export interface CodeBlock {
  kind: 'code';
  id: string;
  html: string;
}

export interface DiagramNode {
  id: string;
  label: string;
  /** The label broken to fit the box. */
  lines: string[];
  kind: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DiagramEdge {
  from: string;
  to: string;
  label: string;
  points: { x: number; y: number }[];
}

export interface DiagramBlock {
  kind: 'diagram';
  id: string;
  title: string;
  width: number;
  height: number;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  /** The entities marked: where the lesson sits on the picture. */
  highlight?: string[];
  problem?: string;
}

export interface TourStop {
  anchor: string;
  repo: string;
  path: string;
  /** First line shown, from 1. */
  startLine: number;
  /** Highlighted lines, as HTML. */
  html: string;
  /** `live`: read from the working tree now; `built`: from the build's commit, the code having moved. */
  source: 'live' | 'built';
  commit?: string;
  noteHtml: string;
  /** The lines shown, as text. */
  code: string;
  /** Parts of the code with a note each, found by their text; in the order written. */
  parts?: TourPart[];
  /** Parts whose text is no longer in the code: not shown. */
  lost?: string[];
  truncated: boolean;
  problem?: string;
}

/** A part of a stop's code: its lines, counted from 1 within the stop, and its note. */
export interface TourPart {
  from: number;
  to: number;
  noteHtml: string;
}

/** The kinds of behaviour diagram: who calls whom; a lifecycle; a process with branches. */
export type BehaviourKind = 'sequence' | 'states' | 'activity';

export interface BehaviourNode {
  id: string;
  label: string;
  shape: 'participant' | 'state' | 'action' | 'decision' | 'start' | 'end';
  /** The label broken to fit the shape. */
  lines: string[];
  /** The map entity it is, when it is one. */
  entity?: string;
  noteHtml: string;
  /** Its code, read live, when it names an anchor. */
  code?: TourStop;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BehaviourEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  /** `call` and `reply` (dashed), `async` (open arrow): messages; `move`: a transition or a flow. */
  style: 'call' | 'reply' | 'async' | 'move';
  noteHtml: string;
  code?: TourStop;
  points: { x: number; y: number }[];
}

/** A path through the diagram: its steps are edges, walked from `start`. */
export interface BehaviourScenario {
  title: string;
  noteHtml: string;
  start: string;
  steps: string[];
  problem?: string;
}

/** A sequence, state or activity diagram: drawn, played scenario by scenario, and driven by the reader. */
export interface BehaviourBlock {
  kind: BehaviourKind;
  id: string;
  title: string;
  nodes: BehaviourNode[];
  edges: BehaviourEdge[];
  scenarios: BehaviourScenario[];
  width: number;
  height: number;
  /** What does not hold: ids not in the map, edges to nothing, and the like. */
  problems: string[];
}

export interface CodeTourBlock {
  kind: 'code-tour';
  id: string;
  title: string;
  stops: TourStop[];
}

export interface StepperStep {
  /** The map entity where the step happens. */
  at: string;
  noteHtml: string;
  /** The step's code, read live, when it names an anchor. */
  code?: TourStop;
  problem?: string;
}

/** A flow over time, drawn on the map's diagram: a token travels from step to step. */
export interface StepperBlock {
  kind: 'stepper';
  id: string;
  title: string;
  diagram: DiagramBlock;
  steps: StepperStep[];
}

export interface CheckChoice {
  html: string;
  right: boolean;
  /** What choosing it shows: for a wrong one, the misconception and why. */
  explainHtml: string;
}

/**
 * A predict (a guess before the explanation) or a self-check (after it):
 * a choice, an order to put back, or pairs to match. Nothing is scored.
 */
export interface CheckBlock {
  kind: 'predict' | 'self-check';
  mode: 'choice' | 'order' | 'match';
  id: string;
  /** The question, as HTML. */
  titleHtml: string;
  /** choice: the choices. */
  choices: CheckChoice[];
  /** order: the items, in the right order. */
  items: string[];
  /** match: the pairs, as HTML. */
  pairs: { left: string; right: string }[];
  /** Shown once answered. */
  revealHtml: string;
  /** The block as plain text: Ask's context. */
  text: string;
  refs: string[];
  problem?: string;
}

/** "Find where X happens": the learner gives a place, the agent judges it. */
export interface FindBlock {
  kind: 'find-in-code';
  id: string;
  titleHtml: string;
  /** The place: shown by "Show me", never sent before. */
  answer?: TourStop;
  revealHtml: string;
  /** The task, the place and the reveal as text, for the agent. */
  text: string;
  refs: string[];
  problem?: string;
}

/** The way into an outcome's dialogue, from a lesson. */
export interface DialogueBlock {
  kind: 'dialogue';
  id: string;
  outcome: string;
  outcomeTitle: string;
  title: string;
  introHtml: string;
  problem?: string;
}

/** A custom widget: its own page in a sandboxed frame, with the lesson's data. */
export interface WidgetBlock {
  kind: 'widget';
  id: string;
  /** The widget's folder name, under `drillme/widgets/`. */
  widget: string;
  title: string;
  titleHtml: string;
  /** Its page, with a version that changes with its files. */
  src: string;
  /** The JSON in the directive: what the widget starts from. */
  data: unknown;
  captionHtml: string;
  /** The widget, in words, for the agent. */
  text: string;
  refs: string[];
  problem?: string;
}

export interface UnsupportedBlock {
  kind: 'unsupported';
  id: string;
  name: string;
}

export type Block =
  | ProseBlock
  | HeadingBlock
  | CodeBlock
  | DiagramBlock
  | CodeTourBlock
  | BehaviourBlock
  | StepperBlock
  | CheckBlock
  | FindBlock
  | DialogueBlock
  | WidgetBlock
  | UnsupportedBlock;

export interface LessonView {
  meta: LessonMeta;
  /** The outcomes this lesson serves, with their statements. */
  outcomes: OutcomeView[];
  blocks: Block[];
  qna: QnaView[];
  /** The code it names changed since the course was built: its prose may be out of date. */
  drift?: { commits: number; paths: string[] };
}

export interface LessonProgress {
  opened?: string;
  read?: string;
  /** The lesson's version when it was read. */
  version?: string;
}

export interface ProgressView {
  track?: string;
  current?: string;
  lessons: Record<string, LessonProgress>;
}

export type AgentState =
  | { kind: 'ready'; agent: string; version?: string; tested: boolean }
  | { kind: 'no-agent'; agent: string; reason: string }
  | { kind: 'needs-trust'; agent: string; directory: string };

export interface ModelView {
  /** In the agent's own names. */
  id: string;
  label: string;
}

export interface StatusView {
  agent: AgentState;
  /** The models the reader may choose, the agent's default aside. */
  models: ModelView[];
  /** The model chosen for new questions and dialogues; none: the agent's default. */
  model?: string;
  /** Problems found in the course folder, for whoever maintains it. */
  problems: string[];
  runtimeFormat: number;
}

export interface Citation {
  repo?: string;
  path: string;
  line?: number;
}

export interface AskTurn {
  role: 'learner' | 'agent';
  text: string;
  html?: string;
  read?: Citation[];
  /** For a find-in-code answer: the agent's verdict on the place given. */
  verdict?: 'right' | 'close' | 'wrong';
  at: string;
}

export interface AskThread {
  id: string;
  /** `find`: the thread of a find-in-code task; else a question. */
  kind?: 'ask' | 'find';
  lesson: string;
  block: string;
  /** What was asked about, when it is not the block's text: lines of code, e.g. `src/a.ts:3–7`. */
  about?: string;
  /** The model the thread runs on; none: the agent's default. */
  model?: string;
  /**
   * The text it was asked on, when the lesson no longer holds it (rewritten
   * since): the page shows the thread apart, with this text, not on a block.
   */
  earlier?: string;
  turns: AskTurn[];
  /** `thinking` while the agent works on the last question. */
  state: 'thinking' | 'answered' | 'failed';
  failure?: string;
}

export type ServerEvent =
  | { type: 'course-changed' }
  | { type: 'status'; status: StatusView }
  | { type: 'thread'; thread: AskThread }
  | { type: 'dialogue'; dialogue: DialogueView }
  | { type: 'harvest' }
  | { type: 'reading'; thread: string; summary: string };

export interface DialogueTurn {
  role: 'learner' | 'agent';
  text: string;
  html?: string;
  read?: Citation[];
  /** The learner's kind of reply: an answer, asking for a hint, or ending here. */
  reply?: 'answer' | 'hint' | 'end';
  at: string;
}

/** A point of the outcome's understanding target, as the dialogue reached it. Not a score. */
export interface DialogueThread {
  point: string;
  state: 'touched' | 'clear';
}

/** An outcome's dialogue, kept on the learner's machine. */
export interface DialogueView {
  /** The outcome's id. */
  id: string;
  /** The lesson it was started from. */
  lesson: string;
  /** Grows with every change, so that the page keeps the newest it was given. */
  rev: number;
  /** The model the dialogue runs on; none: the agent's default. */
  model?: string;
  turns: DialogueTurn[];
  threads: DialogueThread[];
  /** `thinking`: the agent's turn; `waiting`: the learner's; `ended`: wrapped up. */
  state: 'thinking' | 'waiting' | 'ended' | 'failed';
  wrapUp?: { html: string; clear: string[]; secondLook: string[]; notTaught?: string[] };
  failure?: string;
}

/** A candidate harvested from a conversation: rewritten, editable, sent only by the learner. */
export interface HarvestCandidate {
  id: string;
  kind: 'qna' | 'misconception' | 'gap';
  /** A QnA's question; a note's title. */
  title: string;
  /** A QnA's answer; a note's text. Markdown. */
  text: string;
  /** The text as HTML, in a view for the page. */
  html?: string;
  refs: string[];
  /** A QnA's symbol anchors, `entity#symbol`. */
  anchors: string[];
  /** A QnA's check against the code. */
  check?: { state: 'checked' | 'unconfirmed'; note: string; files: Citation[] };
  /** A QnA that duplicates an existing one: its id. */
  merge?: string;
  include: boolean;
  /** The learner changed its text: a new extraction keeps it. */
  edited: boolean;
  /** The file it was written to, once sent. */
  sentTo?: string;
  /** The learner put it away for good: a new extraction does not bring it back. */
  dismissed?: boolean;
}

/** What one conversation gave. */
export interface HarvestSource {
  /** `thread:<id>` or `dialogue:<outcome>`. */
  source: string;
  lesson: string;
  label: string;
  /** The turns extracted. */
  upTo: number;
  extractedAt?: string;
  state: 'extracting' | 'done' | 'failed';
  failure?: string;
  candidates: HarvestCandidate[];
}

export interface HarvestView {
  sources: HarvestSource[];
  /** Conversations with turns not extracted yet. */
  stale: number;
}

export interface SearchEntry {
  kind: 'lesson' | 'qna';
  id: string;
  title: string;
  text: string;
  lesson?: string;
}
