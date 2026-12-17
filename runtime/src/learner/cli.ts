import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadCourse } from '../course/load.js';
import { EXTRACT_RULES, extraction, extractionMaterial, Harvest } from './harvest.js';

export const HARVEST_HELP = `drillme harvest — what a learner's questions give the course

Usage:
  drillme harvest list [--json]        The candidates kept, by conversation, and the
                                       conversations not harvested yet.
  drillme harvest material <source>    What extracting a conversation needs: the rules and
                                       the conversation, to give to an agent.
  drillme harvest put <file>|-         Keep an extraction, JSON { source, candidates }.
  drillme harvest edit <source> <id> [--include | --leave-out] [--title <t>] [--text <t>]
                                       Change a candidate before it is sent.
  drillme harvest send                 Write the included candidates into the course:
                                       QnA into drillme/qna/, notes into drillme/inbox/.

  --dir   The folder that holds drillme/ (default: the current folder).
`;

function parse(argv: string[]) {
  return parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      json: { type: 'boolean' },
      include: { type: 'boolean' },
      'leave-out': { type: 'boolean' },
      title: { type: 'string' },
      text: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
}

export async function harvestCommand(argv: string[]): Promise<number> {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HARVEST_HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (values.help || command === undefined) {
    console.log(HARVEST_HELP);
    return command === undefined && !values.help ? 2 : 0;
  }
  const course = await loadCourse(resolve(values.dir ?? '.'));
  const harvest = new Harvest(course.folder);

  switch (command) {
    case 'list': {
      const view = await harvest.view(course);
      const stale = await harvest.stale(course);
      if (values.json) {
        console.log(JSON.stringify({ ...view, staleSources: stale.map((c) => c.source) }, null, 2));
        return 0;
      }
      for (const source of view.sources) {
        console.log(`${source.label} (${source.source}) — ${source.state}`);
        if (source.failure !== undefined) console.log(`  ${source.failure}`);
        for (const c of source.candidates) {
          const mark =
            c.sentTo !== undefined
              ? 'sent'
              : c.dismissed === true
                ? 'dismissed'
                : c.include
                  ? 'in'
                  : 'out';
          const check =
            c.check === undefined
              ? ''
              : c.check.state === 'checked'
                ? ' · checked'
                : ` · unconfirmed: ${c.check.note}`;
          console.log(`  [${mark}] ${c.id} — ${c.kind}: ${c.title}${check}`);
        }
      }
      if (view.sources.length === 0) console.log('Nothing harvested yet.');
      if (stale.length > 0) {
        console.log(
          `\nNot harvested yet: ${stale.map((c) => `${c.source} (${c.label})`).join(', ')}`,
        );
      }
      return 0;
    }
    case 'material': {
      const source = rest[0];
      if (source === undefined) {
        console.error('Which conversation? Give its source, as `list` names it.');
        return 2;
      }
      console.log(
        [
          EXTRACT_RULES,
          '',
          await extractionMaterial(course, source, course.folder),
          '',
          'Write the candidates as JSON { "source": "<this source>", "candidates": [ { "kind", "title", "text", "refs", "anchors", "check": { "state", "note", "files": [ { "repo", "path", "line" } ] }, "merge" } ] } and keep them with `drillme harvest put <file>`.',
        ].join('\n'),
      );
      return 0;
    }
    case 'put': {
      const file = rest[0];
      if (file === undefined) {
        console.error('Give the file of the extraction, or - for standard input.');
        return 2;
      }
      const text =
        file === '-'
          ? await new Response(process.stdin as unknown as ReadableStream).text()
          : await readFile(file, 'utf8');
      const input = extraction.safeParse(JSON.parse(text));
      if (!input.success) {
        console.error(`Not an extraction: ${input.error.message}`);
        return 1;
      }
      const kept = await harvest.put(course, input.data);
      console.log(`Kept ${kept.candidates.length} candidate(s) of ${kept.source}.`);
      return 0;
    }
    case 'edit': {
      const [source, id] = rest;
      if (source === undefined || id === undefined) {
        console.error('Give the source and the candidate id, as `list` names them.');
        return 2;
      }
      const change: { include?: boolean; title?: string; text?: string } = {};
      if (values.include) change.include = true;
      if (values['leave-out']) change.include = false;
      if (values.title !== undefined) change.title = values.title;
      if (values.text !== undefined) change.text = values.text;
      try {
        await harvest.edit(source, id, change);
      } catch (error) {
        console.error((error as Error).message);
        return 1;
      }
      console.log('Changed.');
      return 0;
    }
    case 'send': {
      const { written, message } = await harvest.send(course);
      if (written.length === 0) {
        console.log('Nothing to send: no candidate is included.');
        return 0;
      }
      console.log(
        `Written:\n${written.map((f) => `  ${f}`).join('\n')}\n\nA commit message: ${message}`,
      );
      return 0;
    }
    default:
      console.error(`Unknown step: ${command}\n\n${HARVEST_HELP}`);
      return 2;
  }
}
