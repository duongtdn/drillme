---
name: update
description: Bring this project's drillme course up to date with the code that moved since it was built, fold in the notes and feedback readers sent (drillme/inbox/), and rework what readers found hard - map, then plan, then lessons, reviewing only what changed.
argument-hint: "[\"<lesson or track>: <feedback>\"]"
disable-model-invocation: true
---

# /drillme:update

Arguments: `$ARGUMENTS`

The course was built from a commit of each repository (`drillme/state.json`).
The code moved on, and readers may have sent notes (`drillme/inbox/`:
common mix-ups, lesson gaps, feedback on a lesson or a track). You bring the course up to date, layer by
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
   learners' notes in the inbox. Then `course check`. Besides drift, it
   notes what a course built by an older drillme lacks, and each of these
   is work for this update, even when no code moved:
   - a track that does not open with an orientation outcome (the
     approach in `plan.md`, "The approach");
   - a code tour stop "with no notes beside them": a long stop with no
     `::part` (`build.md`, "Notes beside the code");
   - a part whose text is gone (the code moved).
   - `$ARGUMENTS` holds feedback (`<lesson, track or "course">: <what>`):
     treat it as a `feedback` note on that target (§3, §4).
   - Nothing listed, no such note of `course check`, no inbox note, no
     feedback: say the course is up to date; stop.
3. Tell the user in a few lines what moved and what it reaches, and what
   you will do. Team mode: ask before starting (a big change may be worth
   a fresh `/drillme:init` of part of the map instead).

## 1. Classify each change

For each entity listed, read the diff of its anchored files since the
build (`git diff <commit> -- <path>`, the commit from `course changes`)
and the entity's file, and class the change against what the entity
claims:

| Class | What it means | What you do |
|---|---|---|
| no impact | the claims still hold | nothing |
| anchor moved | the symbol was renamed or moved; deleted file | fix the anchor (`map.md`) |
| a code claim wrong | what the entity says the code does is no longer true | rewrite the claim from the code |
| an intent claim possibly wrong | why it is so, or what is meant, may no longer hold | team: ask the maintainer; solo: infer it again (below) |
| a new concept | the change adds something a learner must navigate | propose an entity (or a relation), maybe an outcome |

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
- a **feedback** note on a track or on the course (its `refs`), or a track
  `course check` says opens without an orientation outcome: the course's
  shape. Read the feedback, then revise the plan by the steps of
  `${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md` §2–§3 (no new goal): most
  often the approach in `plan.md` — an orientation outcome first, the
  parts in the picture's order, each outcome placed on the picture.

Change only those outcomes, then hold the gates of the touched layers
(outcomes, evidence, activities) as `plan.md` and `gates.md` say. No plan
change: skip.

## 4. The lessons

The lessons to rebuild: those `course changes` lists (they name a changed
entity), those of an outcome whose evidence or activities changed, and
those a gap note names, those a `feedback` note names, and, when the plan
gained an orientation outcome, its lessons and every lesson that should
now open with "where this sits" (`build.md`, "Lead the reader in"), and
those with a code tour stop `course check` notes "with no notes beside
them". For each, outcome by outcome, as `build.md` says:

1. Read the lesson against the new code and the new plan; change what is
   no longer true or no longer enough; leave the rest as it is (the
   learner who read it should find the same lesson, corrected).
   For a `feedback` note, rework what the reader says did not work, as
   far as it goes and as `build.md` says to write (more is not better: a
   lesson "too dense" gets shorter and steadier, not longer); keep what
   worked.
   A code tour stop with no notes beside it: add its parts as `build.md`
   says ("Notes beside the code"): two to five, one idea each, its own
   note kept as what the whole does. A stop that does one thing is
   explained as a whole: mark it `::stop{anchor=… parts=none}` (a tour
   of one stop: `:::code-tour{anchor=… parts=none}`), so the check no
   longer notes it.
   A code tour part whose text is gone (`course check`: "the part … is
   not in its code"): find where that idea now sits and rewrite its
   `from`/`to`, or its note, or drop it.
2. When the change matters to a learner who read it before, add at the
   top of its frontmatter `changes`, newest first:
   `- { at: <today, YYYY-MM-DD>, what: "<one or two sentences: what is now different, for the learner>" }`.
   Wording, typos, a moved anchor: no entry. Parts added to a code tour:
   one entry, "The code tour now explains each block beside the code".
3. A QnA `course changes` lists: check its answer against the new code;
   fix it, or remove it if it no longer applies; keep its `anchors`
   current.
4. `course check`, then the review of the outcome's lessons (`gates.md`),
   then `course stage build approved --outcome <id>`.

## 5. The end

1. Remove each inbox note you folded in (§3, §4), feedback included. A note you did not take
   in (not true of the code, or out of scope): team: say why and ask
   whether to remove it; solo: remove it and say why.
2. `course updated`: records today's commits and the date of the update.
3. `course check`: no error, and no lesson left touched.
4. The report, in the session: what moved, each change's class and what
   was done, the intent claims and their fate, the notes and feedback
   folded in (for each feedback: what you changed for it), the
   lessons that now tell their readers what changed, and in team mode any
   gate left waiting. List the files you wrote and suggest a commit
   message (`drillme: update to <short commits>`).
