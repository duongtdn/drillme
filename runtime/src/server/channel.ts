import { defineChannel, notice } from '@duongtdn/agent-cockpit/channel';
import { z } from 'zod';

export const citation = z.object({
  repo: z.string().optional().describe('The repository, as the prompt names it.'),
  path: z.string().describe('The file, relative to its repository.'),
  line: z.number().int().positive().optional().describe('The line the claim rests on.'),
});

export const answer = z.object({
  thread: z.string().describe('The thread id the prompt gave.'),
  markdown: z.string().min(1).describe('The answer, in Markdown, short and plain.'),
  read: z.array(citation).describe('The files you read and rely on, most important first.'),
});

/** What drillme's agents tell the server. Declared once, served to every session. */
export const channel = defineChannel({
  answer: notice({
    description:
      'Give the learner your answer to their question, once you have read the code it rests on. Call it once per question, then end your turn.',
    input: answer,
  }),
});

export type Answer = z.infer<typeof answer>;
