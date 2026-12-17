import { defineChannel, notice, request } from '@duongtdn/agent-cockpit/channel';
import { z } from 'zod';
import { extraction } from '../learner/harvest.js';

export const citation = z.object({
  repo: z.string().optional().describe('The repository, as the prompt names it.'),
  path: z.string().describe('The file, relative to its repository.'),
  line: z.number().int().positive().optional().describe('The line the claim rests on.'),
});

export const answer = z.object({
  thread: z.string().describe('The thread id the prompt gave.'),
  markdown: z.string().min(1).describe('The answer, in Markdown, short and plain.'),
  read: z.array(citation).describe('The files you read and rely on, most important first.'),
  verdict: z
    .enum(['right', 'close', 'wrong'])
    .optional()
    .describe(
      'Only for a find-in-code thread: whether the place the learner gave is the one asked for, close to it, or elsewhere.',
    ),
});

export const said = z.object({
  dialogue: z.string().describe('The dialogue id the prompt gave.'),
  markdown: z.string().min(1).describe('Your turn, in Markdown: short, ending with one question.'),
  read: z.array(citation).describe('The files you read for this turn, most important first.'),
  threads: z
    .array(
      z.object({
        point: z.string().min(1).describe('A point of the understanding target, in a few words.'),
        state: z
          .enum(['touched', 'clear'])
          .describe('`clear` once the learner stated it themselves; else `touched`.'),
      }),
    )
    .describe('Every point the dialogue reached so far, in the order reached.'),
});

export const reply = z.object({
  reply: z
    .enum(['answer', 'hint', 'end'])
    .describe('`answer`: the learner answered; `hint`: they ask for a hint; `end`: they end here.'),
  text: z.string().describe("The learner's words."),
});

export const wrapUp = z.object({
  dialogue: z.string().describe('The dialogue id the prompt gave.'),
  markdown: z
    .string()
    .min(1)
    .describe('A few sentences: what the learner made clear, what is left.'),
  clear: z.array(z.string()).describe('The points the learner made clear, in a few words each.'),
  secondLook: z
    .array(z.string())
    .describe('The points worth a second look, in a few words each, with the lesson to reread.'),
  notTaught: z
    .array(z.string())
    .optional()
    .describe(
      "The target's points the lessons the learner read do not teach, in a few words each: not asked; a gap for the course.",
    ),
});

/** What drillme's agents tell the server. Declared once, served to every session. */
export const channel = defineChannel({
  answer: notice({
    description:
      'Give the learner your answer to their question, once you have read the code it rests on. Call it once per question, then end your turn.',
    input: answer,
  }),
  say: request({
    description:
      'Say your next turn of the dialogue to the learner, and wait for their reply. Returns { reply, text }: their answer, a request for a hint, or that they end here.',
    input: said,
    output: reply,
  }),
  candidates: notice({
    description:
      'Give the candidates you harvested from the conversation, rewritten and checked (none when nothing is worth taking). Call it once, then end your turn.',
    input: extraction,
  }),
  wrapUp: notice({
    description:
      'End the dialogue with its wrap-up, when the learner ends it or every point is clear. Then end your turn.',
    input: wrapUp,
  }),
});

export type Answer = z.infer<typeof answer>;
export type Said = z.infer<typeof said>;
export type Reply = z.infer<typeof reply>;
export type WrapUp = z.infer<typeof wrapUp>;
