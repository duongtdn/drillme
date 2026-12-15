import { extname } from 'node:path';
import { type BundledLanguage, bundledLanguages, createHighlighter, type Highlighter } from 'shiki';

const THEMES = { light: 'github-light', dark: 'github-dark' } as const;

/** File extensions whose language shiki knows under another name. */
const BY_EXTENSION: Record<string, string> = {
  mjs: 'javascript',
  cjs: 'javascript',
  mts: 'typescript',
  cts: 'typescript',
  yml: 'yaml',
  h: 'c',
  hpp: 'cpp',
  cc: 'cpp',
  kt: 'kotlin',
  rb: 'ruby',
  rs: 'rust',
  py: 'python',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  md: 'markdown',
};

let highlighter: Promise<Highlighter> | undefined;

function shiki(): Promise<Highlighter> {
  highlighter ??= createHighlighter({ themes: Object.values(THEMES), langs: [] });
  return highlighter;
}

function known(lang: string): lang is BundledLanguage {
  return Object.hasOwn(bundledLanguages, lang);
}

export function languageOf(path: string): string {
  const extension = extname(path).slice(1).toLowerCase();
  const lang = BY_EXTENSION[extension] ?? extension;
  return known(lang) ? lang : 'text';
}

/**
 * Highlights code as HTML for both themes: each token carries
 * `--shiki-light` and `--shiki-dark`, which the page's style picks from.
 */
export async function highlight(code: string, lang: string): Promise<string> {
  const h = await shiki();
  const name = known(lang) ? lang : 'text';
  if (name !== 'text' && !h.getLoadedLanguages().includes(name)) await h.loadLanguage(name);
  return h.codeToHtml(code, { lang: name, themes: THEMES, defaultColor: false });
}
