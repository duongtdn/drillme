import type { Job } from '@duongtdn/agent-cockpit';

/**
 * The cockpit fixes a job's model when it is created, so a job that the
 * reader runs on a model of their choice is one job per model: `ask` on
 * the agent's default, `ask@opus` on `opus`, and so on.
 */
export function jobId(base: string, model: string | undefined): string {
  return model === undefined ? base : `${base}@${model}`;
}

/** The job on the agent's default, then one per model offered. */
export function perModel(make: (model?: string) => Job, models: string[]): Job[] {
  return [make(), ...models.map((model) => make(model))];
}

/** A model the cockpit has a job for; else the agent's default (undefined). */
export function offered(models: string[], model: string | undefined): string | undefined {
  return model !== undefined && models.includes(model) ? model : undefined;
}
