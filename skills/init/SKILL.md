---
name: init
description: Build an interactive course that teaches this codebase, in drillme/ - a project map, a plan from outcomes to activities, then lessons, one outcome at a time - with the maintainer (team mode) or for a learner on their own (solo mode). Run again to resume where it stopped.
argument-hint: "[team|solo]"
disable-model-invocation: true
---

# /drillme:init

Arguments: `$ARGUMENTS`

You make a course that teaches a developer to work in this project: a
**map** of what they must navigate, a **plan** (outcomes → evidence →
activities), and **lessons** a local web page serves, where every
paragraph can be asked about and every code stop reads the real code.

## Rules that hold throughout

- **You write files, never git.** Write the course in the working tree;
  make no branch, commit, push or pull request. At the end, say what you
  wrote and suggest a commit message: how it reaches the repository is the
  user's call.
- **You find, you don't invent.** Every claim about the code cites where it
  lives (`repo/path#symbol` or `path:line`). What the code cannot tell is
  asked (team) or inferred from evidence and marked so (solo). Never
  present a guess as a fact.
- **Ask one question at a time**, each with suggestions drawn from what
  you found, and a default the person can take by saying "go on". Ask in
  the language the user writes in; write every file in English unless the
  user asks for another language for the course.
- **The course folder** is `drillme/` in the session's folder (the
  project's root, which may hold several repositories). Its format is
  `${CLAUDE_PLUGIN_ROOT}/docs/course-format.md`: read it before writing
  any course file.
- **The steps that need exactness** (state, hashes, sizes, checks) are
  done by the runtime's commands; run them as
  `"${CLAUDE_PLUGIN_ROOT}/scripts/drillme" course <step>` (written `course
  <step>` below) from the project's root. Never edit `drillme/state.json`
  by hand.
- **Agent-specific parts** are marked *(Claude Code)*; another agent does
  the same with its own means.

## 0. Where it stands

Run `course status`.

- **"No course here"** → a new course: go to §1.
- **A course** → summarize in a few lines where it stands (mode, each stage,
  lessons written) and go on at the first stage that is not `approved`.
  When every stage is approved, run `course check`: if it lists **planned
  forms the runtime now draws**, name those lessons and ask whether to
  rebuild them (`references/build.md`, "Rebuilding planned forms"; solo:
  rebuild without asking).
  If it says the code a lesson names changed since the build, that
  learners' notes or feedback wait in the inbox, that a track does not
  open with an orientation outcome, or that code tour stops have no notes
  beside them, say so and suggest `/drillme:update`.
  First, for every approved layer the status names as **edited since**
  (the maintainer edited files by hand between runs), name the files and
  ask: *accept the edits* (run `course stage <stage> approved` again) or
  *review that layer again* (set it, and each later approved layer, to
  `review`, then hold their gates again in order; a later layer's gate is
  short: "does it still fit?"). In solo mode, accept edits without asking
  and say so.
- A course with no `stages` in its state (made by hand or by an older
  version): ask whether to adopt it (approve each layer that exists as it
  is) or rebuild the missing layers.

## 1. A new course

1. **Mode.** If `$ARGUMENTS` names it, use it; otherwise ask *(Claude
   Code: a choice question)*: "Are you a maintainer of this project, making
   a course for newcomers (**team**), or are you learning it yourself
   (**solo**)?" Never guess it.
2. **Solo: the learner's intent**, 2–3 short questions, each skippable,
   each with suggestions from a first look at the README: why they learn it
   (contribute, use it, embed it, review it…), their background (languages,
   similar tools), what they want to be able to do first. Skipped: "be able
   to contribute: understand the architecture well enough to change it".
   (Team mode asks its questions later, once the map exists.)
3. Run `course start --mode <team|solo>`, then `course ignore`. If
   `ignore` says the course itself is ignored (a repository that ignores by
   whitelist), add the rules that let `drillme/` in but keep
   `drillme/.learner/` and `drillme/.work/` out, in that `.gitignore`, and
   run `course ignore` again until it passes. Say which file you changed.
4. Write `drillme/plan/intent.md` with what you were told so far (solo:
   the learner's answers, or the default taken).

## 2. Stages

Each stage follows `${CLAUDE_PLUGIN_ROOT}/skills/init/references/gates.md`
for its review: in **team** mode a gate held in this session with the
maintainer; in **solo** mode the verifier, then on. Before a stage's work,
run `course stage <stage> drafting`; before its gate, `course stage <stage>
review`; when it passes, `course stage <stage> approved` (solo: `--by
verifier` for the map and lessons, `--by learner` for the plan). A run
that stops anywhere resumes from these.

1. **Map** — read `references/map.md` and do it: size the project, survey
   it with explorers, choose the taxonomy (team: confirmed first), the
   interview on what code cannot tell, the entity files, `course check`.
2. **Outcomes** — read `references/plan.md`, part "Outcomes": the plan
   interview (team), tracks, outcomes.
3. **Evidence** — `references/plan.md`, part "Evidence".
4. **Activities** — `references/plan.md`, part "Activities", which also
   lists each outcome's lessons.
5. **Build** — read `references/build.md`: lessons one outcome at a time,
   in learning order; the server started when the first lesson is ready.

## 3. The end

When every stage is approved (or the user stops), run `course check` and
`course status`, then tell the user, briefly:

- what was written (folders and counts), and what still waits (lessons not
  written, findings of the check, claims marked *inferred*);
- the URL of the course, if the server runs (`/drillme:serve` starts it
  later);
- a suggested commit message, e.g. `docs(drillme): course map, plan and
  first lessons`, and that committing and sharing it is theirs to do
  (team: newcomers run `npx drillme serve` in the project once it is in
  the repository).
