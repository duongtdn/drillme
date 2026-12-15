import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { type AgentRow, agentVersion } from './agents.js';
import { CourseFormatTooNew, FORMAT, loadCourse, NoCourse } from './course/load.js';

const run = promisify(execFile);

export type Verdict = 'ok' | 'warn' | 'fail';

export interface Check {
  name: string;
  verdict: Verdict;
  message: string;
  /** The one thing to do, when something is wrong. */
  fix?: string;
}

async function output(command: string, args: string[], cwd?: string): Promise<string | undefined> {
  try {
    const { stdout } = await run(command, args, { timeout: 10_000, ...(cwd ? { cwd } : {}) });
    return stdout.trim();
  } catch {
    return undefined;
  }
}

/** Compares tmux versions such as `3.2a` and `3.4`. */
export function tmuxAtLeast(version: string, wanted: string): boolean {
  const parse = (v: string) => {
    const match = /(\d+)\.(\d+)([a-z]?)/.exec(v);
    return match === null
      ? [0, 0, 0]
      : [Number(match[1]), Number(match[2]), match[3] ? match[3].charCodeAt(0) - 96 : 0];
  };
  const a = parse(version);
  const b = parse(wanted);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}

/**
 * Checks what `serve` needs and says what to do; it installs nothing.
 * `fail` stops `serve`; `warn` only turns a feature off.
 */
export async function doctor(root: string, agent: AgentRow): Promise<Check[]> {
  const checks: Check[] = [];
  const major = Number(process.versions.node.split('.')[0]);
  checks.push(
    major >= 22
      ? { name: 'Node', verdict: 'ok', message: `Node ${process.versions.node}` }
      : {
          name: 'Node',
          verdict: 'fail',
          message: `Node ${process.versions.node} is too old.`,
          fix: 'Install Node 22 or later.',
        },
  );

  checks.push(
    process.platform === 'linux'
      ? { name: 'Platform', verdict: 'ok', message: 'Linux' }
      : {
          name: 'Platform',
          verdict: 'fail',
          message: `drillme's agent link runs on Linux and WSL2 only, not on ${process.platform} yet.`,
          fix: 'Run it in WSL2 or on Linux.',
        },
  );

  const tmux = await output('tmux', ['-V']);
  if (tmux === undefined) {
    checks.push({
      name: 'tmux',
      verdict: 'fail',
      message: 'tmux is not installed.',
      fix: 'Install tmux 3.2a or later (for example `sudo apt install tmux`).',
    });
  } else if (!tmuxAtLeast(tmux, '3.2a')) {
    checks.push({
      name: 'tmux',
      verdict: 'fail',
      message: `${tmux} is too old.`,
      fix: 'Install tmux 3.2a or later.',
    });
  } else {
    checks.push({ name: 'tmux', verdict: 'ok', message: tmux });
  }

  const version = await agentVersion(agent);
  if (version === undefined) {
    checks.push({
      name: agent.name,
      verdict: 'warn',
      message: `${agent.name} was not found: lessons read, the agent's answers are off.`,
      fix: agent.installAdvice,
    });
  } else {
    checks.push({ name: agent.name, verdict: 'ok', message: `${agent.name} ${version}` });
    const trusted = await agent.trusts(root);
    if (trusted === false) {
      checks.push({
        name: 'Trust',
        verdict: 'warn',
        message: `${agent.name} does not trust ${root} yet: the agent's answers are off until it does.`,
        fix: agent.trustAdvice(root),
      });
    }
  }

  const git = await output('git', ['--version']);
  checks.push(
    git === undefined
      ? {
          name: 'git',
          verdict: 'warn',
          message:
            'git is not installed: "Send to course" is off, and code is read without its commit.',
          fix: 'Install git.',
        }
      : { name: 'git', verdict: 'ok', message: git },
  );
  if (git !== undefined && (await output('gh', ['--version'])) === undefined) {
    checks.push({
      name: 'gh',
      verdict: 'warn',
      message:
        'The GitHub CLI is not installed: pull requests are opened by hand from a printed link.',
    });
  }

  try {
    const course = await loadCourse(root);
    checks.push({
      name: 'Course',
      verdict: course.problems.length === 0 ? 'ok' : 'warn',
      message:
        course.problems.length === 0
          ? `${course.title}: ${course.lessons.size} lessons, format ${course.state.format}`
          : `${course.title}: ${course.problems.length} problems in the course folder:\n${course.problems.map((p) => `    - ${p}`).join('\n')}`,
    });
    if (git !== undefined) {
      const inRepo = await output('git', ['rev-parse', '--is-inside-work-tree'], root);
      const ignored = await output(
        'git',
        ['check-ignore', '-q', join('drillme', '.learner', 'x')],
        root,
      );
      if (inRepo === 'true' && ignored === undefined) {
        checks.push({
          name: 'Privacy',
          verdict: 'warn',
          message: 'drillme/.learner/ is not ignored by git: your questions could be committed.',
          fix:
            course.state.mode === 'solo'
              ? 'Add `drillme/.learner/` to .git/info/exclude.'
              : "Add `drillme/.learner/` to the repository's .gitignore.",
        });
      }
    }
  } catch (error) {
    if (error instanceof NoCourse) {
      checks.push({
        name: 'Course',
        verdict: 'fail',
        message: `No course in ${root}.`,
        fix: 'Run drillme in the folder that holds drillme/, or build one with /drillme:init.',
      });
    } else if (error instanceof CourseFormatTooNew) {
      checks.push({
        name: 'Course',
        verdict: 'fail',
        message: `The course has format ${error.format}; this drillme reads up to ${FORMAT}.`,
        fix: 'Run `npx drillme@latest serve`.',
      });
    } else {
      throw error;
    }
  }
  return checks;
}

export function printChecks(checks: Check[], write: (line: string) => void): void {
  const mark = { ok: '✓', warn: '!', fail: '✗' };
  for (const check of checks) {
    write(`${mark[check.verdict]} ${check.name}: ${check.message}`);
    if (check.fix !== undefined) write(`    → ${check.fix}`);
  }
}
