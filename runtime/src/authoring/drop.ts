import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { type Document, isSeq, parseDocument } from 'yaml';
import { str, strList } from '../course/frontmatter.js';
import { readRawState, writeRawState } from './state.js';

const FENCE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

interface Part {
  file: string;
  doc: Document;
  body: string;
}

async function partsOf(dir: string): Promise<Part[]> {
  let names: string[] = [];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith('.md')).sort();
  } catch {
    return [];
  }
  const parts: Part[] = [];
  for (const name of names) {
    const file = join(dir, name);
    const text = await readFile(file, 'utf8');
    const match = FENCE.exec(text);
    if (match === null) continue;
    parts.push({ file, doc: parseDocument(match[1] ?? ''), body: text.slice(match[0].length) });
  }
  return parts;
}

const save = (part: Part) =>
  writeFile(
    part.file,
    `---\n${part.doc.toString({ flowCollectionPadding: false })}---\n${part.body}`,
  );

/** Takes `id` out of the list at `path`; true when it was there. */
function without(doc: Document, path: (string | number)[], id: string): boolean {
  const list = doc.getIn(path, true);
  if (!isSeq(list)) return false;
  const at = list.items.findIndex(
    (item) => str((item as { value?: unknown }).value ?? item) === id,
  );
  if (at < 0) return false;
  list.items.splice(at, 1);
  return true;
}

export interface DropResult {
  outcome: string;
  /** Files removed: the outcome's, and each lesson no other outcome holds. */
  removed: string[];
  /** Files changed to forget the outcome: tracks, other outcomes, shared lessons. */
  edited: string[];
  /** The lessons kept because another outcome holds them: worth a look. */
  shared: string[];
}

/**
 * Drops an outcome from the course: its file; each lesson that no other
 * outcome holds; its place in tracks (an emptied group goes too), in other
 * outcomes' `depends` and in shared lessons' `outcomes`; its build
 * approval. With `apply` false, only says what it would do.
 */
export async function dropOutcome(root: string, id: string, apply: boolean): Promise<DropResult> {
  const folder = join(root, 'drillme');
  const at = (file: string) => relative(root, file);
  const outcomes = await partsOf(join(folder, 'plan', 'outcomes'));
  const target = outcomes.find((part) => str(part.doc.get('id')) === id);
  if (target === undefined) throw new Error(`No outcome ${id} in drillme/plan/outcomes/.`);
  const result: DropResult = { outcome: id, removed: [at(target.file)], edited: [], shared: [] };
  const writes: Part[] = [];

  const heldElsewhere = new Set<string>();
  for (const part of outcomes) {
    if (part === target) continue;
    for (const lesson of strList(part.doc.toJS()?.lessons)) heldElsewhere.add(lesson);
    if (without(part.doc, ['depends'], id)) writes.push(part);
  }
  const listed = new Set(strList(target.doc.toJS()?.lessons));
  for (const part of await partsOf(join(folder, 'lessons'))) {
    const data = part.doc.toJS() ?? {};
    const lesson = str(data.id);
    if (lesson === undefined) continue;
    const mine = strList(data.outcomes);
    if (!listed.has(lesson) && !mine.includes(id)) continue;
    const others = mine.filter((outcome) => outcome !== id);
    if (others.length === 0 && !heldElsewhere.has(lesson)) {
      result.removed.push(at(part.file));
      continue;
    }
    result.shared.push(lesson);
    if (without(part.doc, ['outcomes'], id)) writes.push(part);
  }
  for (const part of await partsOf(join(folder, 'plan', 'tracks'))) {
    const groups = part.doc.get('groups', true);
    if (!isSeq(groups)) continue;
    let changed = false;
    for (let index = groups.items.length - 1; index >= 0; index--) {
      if (!without(part.doc, ['groups', index, 'outcomes'], id)) continue;
      changed = true;
      const left = part.doc.getIn(['groups', index, 'outcomes'], true);
      if (isSeq(left) && left.items.length === 0) groups.items.splice(index, 1);
    }
    if (changed) writes.push(part);
  }
  result.edited = [...new Set(writes.map((part) => at(part.file)))];
  if (!apply) return result;

  for (const part of writes) await save(part);
  for (const file of result.removed) await rm(join(root, file));
  const state = await readRawState(root);
  const build = (state.stages as Record<string, { outcomes?: Record<string, unknown> }> | undefined)
    ?.build;
  if (build?.outcomes !== undefined) delete build.outcomes[id];
  await writeRawState(root, state);
  return result;
}
