import { parse } from 'yaml';

export interface Document {
  data: Record<string, unknown>;
  body: string;
  /** The line of the file the body starts at, from 1. */
  bodyLine: number;
}

const FENCE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

/** Splits a Markdown file into its YAML frontmatter and its body. */
export function splitFrontmatter(text: string): Document {
  const match = FENCE.exec(text);
  if (match === null) return { data: {}, body: text, bodyLine: 1 };
  const parsed: unknown = parse(match[1] ?? '');
  const data =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  const bodyLine = match[0].split('\n').length;
  return { data, body: text.slice(match[0].length), bodyLine };
}

export function str(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return undefined;
}

export function strList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(str).filter((v): v is string => v !== undefined);
  const one = str(value);
  return one === undefined ? [] : [one];
}

export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
