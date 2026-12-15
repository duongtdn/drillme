import { parse, YAMLError } from 'yaml';

/** Frontmatter that is not valid YAML: where, in words. */
export class FrontmatterError extends Error {}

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
  let parsed: unknown;
  try {
    parsed = parse(match[1] ?? '');
  } catch (error) {
    if (!(error instanceof YAMLError)) throw error;
    // The frontmatter starts on the file's second line.
    const line = (error.linePos?.[0]?.line ?? 0) + 1;
    throw new FrontmatterError(`its frontmatter is not valid YAML (line ${line})`);
  }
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
