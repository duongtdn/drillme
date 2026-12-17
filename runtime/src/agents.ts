import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** A model the reader may choose, in the agent's own names. */
export interface AgentModel {
  id: string;
  label: string;
}

/**
 * What drillme needs to know of a coding agent. Adding an agent is a
 * cockpit driver and a row here; the course itself names no agent.
 */
export interface AgentRow {
  id: string;
  name: string;
  command: string;
  /** Whether the agent has been told to trust a folder; undefined when it cannot be told. */
  trusts(directory: string): Promise<boolean | undefined>;
  trustAdvice(directory: string): string;
  installAdvice: string;
  /**
   * The models offered on the page, in the agent's own names; the agent's
   * own default always comes first, as "Default". `~/.config/drillme/config.json`
   * may replace the list (`models`, by agent id).
   */
  models: AgentModel[];
}

async function claudeTrusts(directory: string): Promise<boolean | undefined> {
  const configDir = process.env.CLAUDE_CONFIG_DIR;
  const file = configDir ? join(configDir, '.claude.json') : join(homedir(), '.claude.json');
  let config: { projects?: Record<string, { hasTrustDialogAccepted?: boolean }> };
  try {
    config = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return undefined;
  }
  // Trust is per folder: one accepted above it does not count (checked on 2.1.347).
  return config.projects?.[resolve(directory)]?.hasTrustDialogAccepted === true;
}

export const AGENTS: AgentRow[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    command: 'claude',
    trusts: claudeTrusts,
    trustAdvice: (directory) =>
      `Run \`claude\` once in ${directory}, choose "Yes, I trust this folder", then exit it.`,
    installAdvice: 'Install Claude Code (https://code.claude.com) and log in with `claude`.',
    // Aliases: they follow the newest model of each family.
    models: [
      { id: 'opus', label: 'Opus' },
      { id: 'sonnet', label: 'Sonnet' },
      { id: 'haiku', label: 'Haiku' },
    ],
  },
];

export interface ConfigFile {
  agent?: string;
  /** The models offered for an agent, by its id, in place of drillme's list. */
  models?: Record<string, unknown>;
}

const MODEL_ID = /^[A-Za-z0-9._:\-[\]/@]{1,100}$/;

/** The models offered for an agent: the config's list for it, if it is a good one, else the row's. */
export function modelsOf(row: AgentRow, config: ConfigFile): AgentModel[] {
  const given = config.models?.[row.id];
  if (!Array.isArray(given)) return row.models;
  const models: AgentModel[] = [];
  for (const entry of given) {
    const id = typeof entry === 'string' ? entry : (entry as { id?: unknown } | null)?.id;
    if (typeof id !== 'string' || !MODEL_ID.test(id) || models.some((m) => m.id === id)) continue;
    const label = (entry as { label?: unknown } | null)?.label;
    models.push({
      id,
      label: typeof label === 'string' && label.trim() !== '' ? label.trim() : id,
    });
  }
  return models;
}

export async function readConfig(): Promise<ConfigFile> {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  try {
    return JSON.parse(await readFile(join(base, 'drillme', 'config.json'), 'utf8')) as ConfigFile;
  } catch {
    return {};
  }
}

export async function agentVersion(row: AgentRow): Promise<string | undefined> {
  try {
    const { stdout } = await run(row.command, ['--version'], { timeout: 10_000 });
    return /\d+\.\d+\.\d+\S*/.exec(stdout)?.[0];
  } catch {
    return undefined;
  }
}

/** The agent: `--agent`, then `~/.config/drillme/config.json`, then the first one installed. */
export async function chooseAgent(flag: string | undefined): Promise<AgentRow> {
  const wanted = flag ?? (await readConfig()).agent;
  if (wanted !== undefined) {
    const row = AGENTS.find((agent) => agent.id === wanted);
    if (row === undefined) {
      throw new Error(
        `drillme does not know the agent "${wanted}". Known: ${AGENTS.map((a) => a.id).join(', ')}.`,
      );
    }
    return row;
  }
  for (const row of AGENTS) if ((await agentVersion(row)) !== undefined) return row;
  return AGENTS[0] as AgentRow;
}
