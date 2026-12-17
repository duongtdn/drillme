import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chooseAgent, modelsOf, readConfig } from './agents.js';
import { doctor, printChecks } from './doctor.js';
import { stopCourseServers } from './running.js';

const HELP = `drillme — serve a course that teaches a codebase

Usage:
  drillme serve [--dir <project>] [--port <n>] [--agent <id>]
  drillme doctor [--dir <project>] [--agent <id>]
  drillme stop [--dir <project>]             Stop the server of this course, wherever it was started.
  drillme course <step> [--dir <project>]   The steps that make a course (drillme course --help).
  drillme harvest <step> [--dir <project>]  What a learner's questions give the course
                                            (drillme harvest --help).
  drillme widget check <id> [--lesson <id>] [--json] [--dir <project>]
                                            Check a custom widget: its files, then a run in a
                                            headless Chrome (when one is found) with its check.json.

  --dir     The folder that holds drillme/ (default: the current folder).
  --port    The port to serve on, on 127.0.0.1 (default 4320; 0 for any free one).
            A server of the same course already running is stopped first.
  --agent   The coding agent: claude-code (default: from ~/.config/drillme/config.json,
            else the one installed).
`;

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    version: string;
  };
  return pkg.version;
}

export async function main(argv: string[]): Promise<number> {
  if (argv[0] === 'course') {
    const { courseCommand } = await import('./authoring/cli.js');
    return courseCommand(argv.slice(1).filter((arg) => arg !== '--help' && arg !== '-h'));
  }
  if (argv[0] === 'harvest') {
    const { harvestCommand } = await import('./learner/cli.js');
    return harvestCommand(argv.slice(1));
  }
  if (argv[0] === 'widget') {
    const { widgetCommand } = await import('./authoring/widget-check.js');
    return widgetCommand(argv.slice(1));
  }
  let parsed: ReturnType<typeof parse>;
  function parse() {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        dir: { type: 'string' },
        port: { type: 'string' },
        agent: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  }
  try {
    parsed = parse();
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.version) {
    console.log(version());
    return 0;
  }
  const command = positionals[0];
  if (command === 'stop' && !values.help) {
    const stopped = await stopCourseServers(resolve(values.dir ?? '.'));
    console.log(
      stopped.length === 0
        ? 'No server of this course is running.'
        : `Stopped the server of this course (process ${stopped.join(', ')}).`,
    );
    return 0;
  }
  if (values.help || command === undefined || !['serve', 'doctor'].includes(command)) {
    (command === undefined || values.help ? console.log : console.error)(HELP);
    return command === undefined || values.help ? 0 : 2;
  }

  const root = resolve(values.dir ?? '.');
  let agent: Awaited<ReturnType<typeof chooseAgent>>;
  try {
    agent = await chooseAgent(values.agent);
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }

  const checks = await doctor(root, agent);
  const failed = checks.some((check) => check.verdict === 'fail');
  if (command === 'doctor' || failed) {
    printChecks(checks, (line) => console.log(line));
    if (command === 'doctor') return failed ? 1 : 0;
    console.error('\ndrillme cannot serve the course until the problems above are fixed.');
    return 1;
  }
  printChecks(
    checks.filter((check) => check.verdict !== 'ok'),
    (line) => console.log(line),
  );

  const port = values.port === undefined ? 4320 : Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`Not a port: ${values.port}`);
    return 2;
  }
  const stopped = await stopCourseServers(root);
  if (stopped.length > 0) {
    console.log(
      `Stopped the server of this course that was running (process ${stopped.join(', ')}).`,
    );
  }
  const { serve } = await import('./server/app.js');
  let served: Awaited<ReturnType<typeof serve>>;
  try {
    served = await serve({ root, port, agent, models: modelsOf(agent, await readConfig()) });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE') {
      console.error(
        `Port ${port} is in use: run with --port <another>, or --port 0 for any free one.`,
      );
      return 1;
    }
    if (code === 'cockpit-locked') {
      console.error('This course is already served by another drillme on this machine.');
      return 1;
    }
    throw error;
  }
  console.log(`\nThe course is ready. Open:\n\n  ${served.link}\n\nStop with Ctrl+C.`);
  await new Promise<void>((done) => {
    const stop = () => {
      served.close().then(done, done);
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  return 0;
}
