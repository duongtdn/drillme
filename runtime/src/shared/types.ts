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
  truncated: boolean;
  problem?: string;
}

export interface CodeTourBlock {
  kind: 'code-tour';
  id: string;
  title: string;
  stops: TourStop[];
}

export interface UnsupportedBlock {
  kind: 'unsupported';
  id: string;
  name: string;
}

export type Block =
  ProseBlock | HeadingBlock | CodeBlock | DiagramBlock | CodeTourBlock | UnsupportedBlock;

export interface LessonView {
  meta: LessonMeta;
  /** The outcomes this lesson serves, with their statements. */
  outcomes: OutcomeView[];
  blocks: Block[];
  qna: QnaView[];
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

export interface StatusView {
  agent: AgentState;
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
  at: string;
}

export interface AskThread {
  id: string;
  lesson: string;
  block: string;
  turns: AskTurn[];
  /** `thinking` while the agent works on the last question. */
  state: 'thinking' | 'answered' | 'failed';
  failure?: string;
}

export type ServerEvent =
  | { type: 'course-changed' }
  | { type: 'status'; status: StatusView }
  | { type: 'thread'; thread: AskThread }
  | { type: 'reading'; thread: string; summary: string };

export interface SearchEntry {
  kind: 'lesson' | 'qna';
  id: string;
  title: string;
  text: string;
  lesson?: string;
}
