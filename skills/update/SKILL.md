---

name: update
description: Bring this project's drillme course up to date with the code that moved since it was built, and fold in the notes learners sent (drillme/inbox/) - map, then plan, then lessons, reviewing only what changed.
disable-model-invocation: true
---

# /drillme:update

The course was built from a commit of each repository (`drillme/state.json`).
The code moved on, and learners may have sent notes (`drillme/inbox/`:
common mix-ups, lesson gaps). You bring the course up to date, layer by
layer, touching only what the changes reach.

## Rules that hold throughout

The rules of `/drillme:init` hold: read its "Rules that hold throughout"
(`${CLAUDE_PLUGIN_ROOT}/skills/init/SKILL.md`). In short: you write files,
never git; you find, you don't invent; one question at a time; the format
is `${CLAUDE_PLUGIN_ROOT}/docs/course-format.md`; exact steps are
`"${CLAUDE_PLUGIN_ROOT}/scripts/drillme" course <step>` (`course <step>`
below). Its references hold for each layer:
`${CLAUDE_PLUGIN_ROOT}/skills/init/references/` — `map.md`, `plan.md`,
`build.md`, and `gates.md` for the review (team: a gate in the session;
solo: the verifier).

## 0. Where it stands

1. `course status`. No course: say `/drillme:init` builds one; stop. The
   map or a plan stage not approved: the course is not finished; say
   `/drillme:init` goes on with it; stop. Lessons still to write are no
   obstacle: update the lessons written; init writes the rest, on the
   updated map and plan.
2. `course changes`. It lists, with no agent: each repository's commits
   and files since the build; the map entities whose anchored files
   changed, with broken anchors (files deleted); the lessons and QnA that
   name them; their outcomes; the files added that no entity anchors; the
   learners' notes in the inbox. Nothing listed: say the course is up to
   date; stop.
3. Tell the user in a few lines what moved and what it reaches, and what
   you will do. Team mode: ask before starting (a big change may be worth
   a fresh `/drillme:init` of part of the map instead).

## 1. Classify each change

For each entity listed, read the diff of its anchored files since the
build (`git diff <commit> -- <path>`, the commit from `course changes`)
and the entity's file, and class the change against what the entity
claims:

| Class                          | What it means                                        | What you do                                            |
| ------------------------------ | ---------------------------------------------------- | ------------------------------------------------------ |
| no impact                      | the claims still hold                                | nothing                                                |
| anchor moved                   | the symbol was renamed or moved; deleted file        | fix the anchor (`map.md`)                              |
| a code claim wrong             | what the entity says the code does is no longer true | rewrite the claim from the code                        |
| an intent claim possibly wrong | why it is so, or what is meant, may no longer hold   | team: ask the maintainer; solo: infer it again (below) |
| a new concept                  | the change adds something a learner must navigate    | propose an entity (or a relation), maybe an outcome    |

The files added that no entity anchors are read the same way: most are
part of an entity already (add an anchor, or nothing); a new module is a
new concept.

**An intent claim** (in the map, or `:inferred[…]` in a lesson): team: ask
the maintainer at the map's gate to confirm, rewrite or drop it. Solo: send
it to the verifier with its old evidence and what changed; keep it
`:inferred` from the evidence that now says it, rewritten to what the
evidence says, or drop it; the report names it either way.

## 2. The map

Apply the map's changes (`map.md` for the format). Review only what
changed (`gates.md`): team: a gate showing the changed entities, old →
new, and the questions on intent claims; solo: the verifier on the changed
claims. Then `course stage map approved` (solo: `--by verifier`).

## 3. The plan

The plan changes when:

- a new concept is worth an outcome, or changes what an outcome needs
  (its evidence, its activities);
- a learner's note in the inbox is a **misconception**: add it to its
  outcome's `## Evidence`, as a misconception to probe, in the words of
  the course (dedupe with those there);
- a **gap** asks for a new activity (most gaps are for a lesson: §4).

Change only those outcomes, then hold the gates of the touched layers
(outcomes, evidence, activities) as `plan.md` and `gates.md` say. No plan
change: skip.

## 4. The lessons

The lessons to rebuild: those `course changes` lists (they name a changed
entity), those of an outcome whose evidence or activities changed, and
those a gap note names. For each, outcome by outcome, as `build.md` says:

1. Read the lesson against the new code and the new plan; change what is
   no longer true or no longer enough; leave the rest as it is (the
   learner who read it should find the same lesson, corrected).
2. When the change matters to a learner who read it before, add at the
   top of its frontmatter `changes`, newest first:
   `- { at: <today, YYYY-MM-DD>, what: "<one or two sentences: what is now different, for the learner>" }`.
   Wording, typos, a moved anchor: no entry.
3. A QnA `course changes` lists: check its answer against the new code;
   fix it, or remove it if it no longer applies; keep its `anchors`
   current.
4. `course check`, then the review of the outcome's lessons (`gates.md`),
   then `course stage build approved --outcome <id>`.

## 5. The end

1. Remove each inbox note you folded in (§3, §4). A note you did not take
   in (not true of the code, or out of scope): team: say why and ask
   whether to remove it; solo: remove it and say why.
2. `course updated`: records today's commits and the date of the update.
3. `course check`: no error, and no lesson left touched.
4. The report, in the session: what moved, each change's class and what
   was done, the intent claims and their fate, the notes folded in, the
   lessons that now tell their readers what changed, and in team mode any
   gate left waiting. List the files you wrote and suggest a commit
   message (`drillme: update to <short commits>`).
