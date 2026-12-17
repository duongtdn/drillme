# Changelog

All notable changes to the `drillme` plugin and the `drillme` npm package.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow semver and stay `0.x` until 1.0.

## [Unreleased]

### Changed

- The marketplace pins the plugin to the release's tag (`ref`), so
  `/plugin install drillme@drillme` gets the released skills, not `main`.
  The release workflow checks the pin matches the tag.

## [0.1.0] - 2026-12-17

### Added

- The runtime's first version (`runtime/`, the npm package `drillme`):
  `drillme serve` and `drillme doctor`. It reads a course folder (format 1,
  [docs/course-format.md](docs/course-format.md)) and serves its web on
  127.0.0.1: the first open with one card per track, the lesson page with
  its lessons in groups and their states, prose, diagrams drawn from the
  map, code tours that read the code live, the lesson's QnA, search, light
  and dark themes. Any paragraph can be asked about: the learner's own
  coding agent answers from the code, read-only, through
  `@duongtdn/agent-cockpit` (Claude Code today).
- The plugin's first commands: `/drillme:init` (map, plan, then lessons,
  with review gates in the session in team mode and a verifier in solo
  mode; resumes where it stopped) and `/drillme:serve`; the subagents
  `explorer` and `verifier`.
- `drillme course`, the steps the authoring commands need exact: `start`,
  `status`, `stage` (approvals with a hash of each layer, so a later run
  names what was edited by hand), `building`, `size` (the survey split into
  units of comparable weight), `check` (anchors, references, diagrams and
  code tours of every lesson) and `ignore`.
- The whole first. A track opens with an orientation outcome (`kind:
  orientation`): the picture of the system's parts and how they relate,
  before any part; later lessons open with that picture, their part
  marked (a diagram's `highlight`), and go from the concept to the code.
  `drillme course check` notes a track without one; `/drillme:update` adds
  it to a course built before.
- Feedback. "Feedback on this lesson" (and on a track) writes what did not
  work for the reader to the inbox; `/drillme:update` reworks the lesson,
  or the plan, through the course's review, and also takes feedback as its
  argument.
- A sequence diagram's reply draws itself in like a call (it did not
  animate), and is dashed as it should be (it was drawn solid).
- Expand: every card that draws (a diagram of the map, a stepper, a
  sequence, state or activity diagram, a code tour, a widget) has a button
  that opens it over the page, filling the window, the drawing grown to the
  room it has (at most 1.8 times); the same card, its step and scenario
  kept. Esc or ✕ closes it; while expanded, ← and → step and the space bar
  plays.
- Diagram labels no longer leave their boxes: a long label breaks into
  lines and its box grows to hold them (the map's diagrams, and the
  sequence, state and activity diagrams); a line the font still draws
  wider is squeezed to fit.
- A sequence diagram lights, at each step, the participants that take part
  in it, and the call's arrow stops at the edge of the callee's
  activation instead of crossing it.
- An order check's rows can be dragged into place (with the mouse
  anywhere on a row, by touch on its grip): the row lifts and follows the
  pointer, the others glide aside, it settles where dropped, and the page
  scrolls near the window's edge. The arrow buttons stay, for the
  keyboard, and glide too; a screen reader hears the new position.
- The count on an Ask button is the questions asked there, follow-ups
  included, not the threads.
- A dialogue helps rather than tests: the agent answers the learner's
  questions, never asks two challenging questions in a row, and offers
  ("Is X clear, or shall we look at Y?") rather than presses. It names a
  lesson by its title and quotes it, never its file and lines, and no
  longer apologizes for pauses (a notice of Claude Code's while it waits
  on the learner). "Talk it through" opens the dialogue in a new tab.
- A dialogue asks only what the lessons the learner read teach: the
  prompt marks the outcome's lessons not read yet and gives those of the
  outcomes it rests on; a point of the target the lessons do not teach is
  not asked but listed in the wrap-up as "Not in the lessons yet", and a
  harvest takes it as a lesson gap. The build names, for each point of an
  outcome's target, the lesson that teaches it.
- Behaviour diagrams: `:::sequence`, `:::states` and `:::activity`, written
  in the lesson one directive per element with its note. The page plays
  each scenario step by step (a message drawn from lifeline to lifeline,
  a token moving between states or actions), the step's note and live
  code in a panel beside; a state or activity diagram can be driven by the
  reader, the moves allowed from where it stands as buttons. `course
  check` checks their structure; the plan and the build say when each
  fits, and their messages, transitions and branches are checked as
  claims.
- `drillme serve` exits when its port is taken, instead of staying
  alive with nothing served; `serve` and `stop` find a course's server
  only as node running drillme, never a wrapper (`timeout`, a shell)
  that names it.
- `/drillme:stop` and `drillme stop` stop the course's server wherever it
  was started; `/drillme:serve` and `drillme serve` stop a server of the
  same course already running first, so they also restart it.
- A question stays on the text it was asked on. Block ids follow the
  lesson's order, so a lesson rewritten by update moved its questions to
  other paragraphs: a thread now keeps the text it was asked on and
  follows it (the same text, or the most like it); a thread whose text is
  gone is listed at the end, "asked on an earlier version of this lesson".
  Ask panels open closed; a count on the Ask button says where questions
  were asked.
- The reader chooses the model. The page's header offers the agent's
  models (Claude Code: Opus, Sonnet, Haiku), its own default first, for
  new questions and dialogues; a conversation keeps the model it started
  on and says which. The list is the agent's, and
  `~/.config/drillme/config.json` may replace it (`models`, by agent id).
- Notes beside the code. A code tour stop may hold parts,
  `::part{from="…" to="…"}`, found by their text in the stop's code: the
  page splits into the code and a panel, a part lights up under the
  pointer and a click shows its note. Any lines can be selected and asked
  about. `course check` names a part whose text is gone, and a long stop
  with no parts (`parts=none` says it is explained as a whole);
  `/drillme:update` rewrites the one and adds parts to the other, in a
  course built before parts too.
- Custom widgets. A lesson may show a widget of its own
  (`:::widget{id=…}`, `drillme/widgets/<id>/`) where no other form can,
  with the plan's reason: it runs in a sandboxed frame with no network and
  no reach into the page, gets the lesson's data and the theme, and may
  open Ask. `drillme widget check <id>` checks its files and plays its
  `check.json` in a headless Chrome, with screenshots; the
  `widget-checker` subagent judges it shows what the lesson says.
- Plan. `/drillme:plan` changes what the course teaches: with a goal it
  adds a track (in solo mode a track is never replaced); without one it
  asks what changed, to add, drop, reorder or reshape outcomes, and writes
  the lessons that change asks for, reviewing only what changed. When the
  code moved since the build, it brings the course up to date first. The
  solo welcome page writes the command for another goal. `drillme course
  drop <outcome>` drops an outcome with the lessons only it holds.
- Update. `/drillme:update` brings a course up to date with the code
  that moved since it was built, and folds in learners' notes from the
  inbox: map, then plan, then lessons, reviewing only what changed. A
  lesson tells the learner who read it what changed (`changes`). A lesson
  whose code moved says so on the page, and `drillme course check` lists
  it; `drillme course changes` shows what the moves reach, and `drillme
  course updated` records the update.
- Harvest. Some quiet minutes after a question is answered, or when a
  dialogue wraps up, an agent rewrites what is worth keeping: a QnA
  checked against the code, a common mix-up, a lesson gap. "What I asked"
  shows them to keep, leave out or edit, and "Send to the course" writes
  QnA into `drillme/qna/` and notes into `drillme/inbox/`; nothing is
  committed. Its Summary tab gives a Markdown summary to copy.
  `/drillme:harvest` and `drillme harvest` do the same in the terminal.
- Find-in-code and dialogue. A find-in-code asks where something happens:
  the learner searches with their own tools and gives the place (paths
  completed), the agent judges it and hints, "Show me" reveals it. A
  dialogue per outcome: the agent leads the learner through the outcome's
  evidence, one question at a time, with hints, "Threads so far" (not a
  score) and a wrap-up; it stays on the machine and goes on where it
  stopped.
- Steppers, predicts and self-checks. A stepper animates a flow on the
  map's diagram: a token travels from step to step, with Play and each
  step's live code. A predict or a self-check (choice, order, match)
  explains each choice, reveals the answer, and offers "Ask about my
  answer"; nothing is scored. `drillme course check` lists lessons whose
  planned forms the runtime now draws, and `/drillme:init` run again
  rebuilds them.
- Lessons mark a claim about intent no one confirmed with
  `:inferred[…]{from=…}`; the page shows the mark and its evidence.
- CI, and a release workflow that publishes the npm package from a tag.

- Repository created.
