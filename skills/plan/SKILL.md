---
name: plan
description: Change this project's drillme course when what it should teach changes - add a track for a new goal, or add, drop, reorder or reshape outcomes - and write the lessons that change asks for, reviewing only what changed.
argument-hint: "[\"<goal>\"]"
disable-model-invocation: true
---

# /drillme:plan

Arguments: `$ARGUMENTS`

The course's plan (`drillme/plan/`) says what it teaches: tracks, one per
kind of learner, each an ordered list of **outcomes** (what the developer
can do), each with its evidence and activities, taught by lessons. When
the intent changes, you change the plan, then write the lessons it now
asks for. Outcomes and lessons are shared between tracks.

## Rules that hold throughout

The rules of `/drillme:init` hold: read its "Rules that hold throughout"
(`${CLAUDE_PLUGIN_ROOT}/skills/init/SKILL.md`). In short: you write files,
never git; you find, you don't invent; one question at a time; the format
is `${CLAUDE_PLUGIN_ROOT}/docs/course-format.md`; exact steps are
`"${CLAUDE_PLUGIN_ROOT}/scripts/drillme" course <step>` (`course <step>`
below). Its references hold for each layer:
`${CLAUDE_PLUGIN_ROOT}/skills/init/references/` — `plan.md` for the
outcomes, evidence and activities, `build.md` for the lessons, and
`gates.md` for the review (team: a gate in the session; solo: the
learner sees a summary, the verifier checks the lessons).

In solo mode **a track is never replaced**: a new goal adds a track; the
learner's track and what they read stay.

## 0. Where it stands

1. `course status`. No course: say `/drillme:init` builds one; stop. The
   map or a plan stage not approved: the course is not finished; say
   `/drillme:init` goes on with it; stop.
2. `course changes`. When the code moved since the build, or learners'
   notes wait in the inbox, the plan would rest on a map that describes
   older code: bring the course up to date first, by the steps of
   `${CLAUDE_PLUGIN_ROOT}/skills/update/SKILL.md`, then come back here.
   Team: ask first, "The code moved since the course was built: update
   it first (recommended), or stop?". Solo: go on without asking, and say
   so in one line.

## 1. What changed

- **`$ARGUMENTS` names a goal**: a new track for it (§2).
- **No goal, team**: ask _(Claude Code: a choice question)_ "What changed
  in what the course should teach?", with suggestions drawn from the plan:
  a new kind of newcomer (a track); an outcome to add to a track; an
  outcome to drop; the order; an outcome to widen or narrow. Then ask
  what you need for it, one question at a time, as `plan.md`'s interview
  does.
- **No goal, solo**: ask what they want to be able to do now, with
  suggestions from the map; their answer is a new goal.

Record the question and answer in `plan/intent.md`, under
`## Learner intent`, with today's date.

## 2. The outcomes

Read the plan, the map and `plan/intent.md` first.

- **A new track**: its outcomes from the goal, as `plan.md` says; it opens
  with the orientation outcome (reuse the course's when its picture fits
  the goal), then the parts the goal needs, in the picture's order. Reuse
  each existing outcome that already teaches what the goal needs (it keeps
  its lessons); write new outcomes only for the rest. Write
  `plan/tracks/<id>.md` with an `order` after the existing tracks; its
  `for` says who it is for, in the learner's words in solo mode.
- **Add an outcome** to a track: as `plan.md` says; place it in a group.
- **Drop an outcome**: run `course drop <id> --dry-run`. It names what
  would go: the outcome's file, each lesson no other outcome holds, its
  place in tracks (an emptied group goes too) and in other outcomes'
  `depends`. Team: show that list at the gate below; only once approved,
  run `course drop <id>`. Solo: run it, and name what went in the report.
  The lessons it keeps because another outcome holds them: read them
  again in §4, for what only served the dropped outcome.
- **Reorder**: the track's groups, and `depends` where it was wrong.
- **Widen or narrow** an outcome: its text and `refs`; its evidence and
  activities follow in §3.

Then `course check`, and the gate of the outcomes (`gates.md`), showing
only what changed: the track as it is now, each outcome added, dropped
or changed. Then `course stage outcomes approved` (solo: `--by learner`).

## 3. Evidence and activities

For each outcome added or changed, and only those: its `## Evidence`, its
gate, `course stage evidence approved`; its `## Activities` (the lessons
that teach it, with the reason for each form), its gate, `course stage
activities approved`; as `plan.md` and `gates.md` say. An existing lesson
may serve a new outcome: list it there rather than write a near copy.

## 4. The lessons

The lessons to write or rewrite: those of the outcomes added or changed,
and those `course drop` kept for another outcome. Outcome by outcome, as
`build.md` says (`course building`, write from the code, `course check`,
the review, `course stage build approved --outcome <id>`).

A lesson that already exists and changes in a way a learner who read it
should know: add an entry to its frontmatter `changes`, newest first,
`- { at: <today>, what: "<what is now different, for the learner>" }`.

If no server is running, say `/drillme:serve` opens the course; a running
one shows the new track and lessons as they are written.

## 5. The end

1. `course check`: no error.
2. When every outcome's lessons are approved: `course stage build
   approved`.
3. The report, in the session: the intent that changed, the track as it is
   now, the outcomes added, dropped (and the lessons that went with them)
   or changed, the lessons written or rewritten, an update run first if
   there was one, and in team mode any gate left waiting. List the files
   you wrote and suggest a commit message (`drillme: plan <what changed>`).
