# The course format

What a course folder holds, as the runtime reads it: format 1. The
authoring commands write it; a person may read and edit it as plain
Markdown. Every file but `state.json` is Markdown with YAML frontmatter.

```
drillme/
  state.json
  map/index.md
  map/<kind>/<entity>.md
  plan/intent.md
  plan/outcomes/<outcome>.md
  plan/tracks/<track>.md
  lessons/<lesson>.md
  qna/<qna>.md
  .work/               authoring's working files (surveys, claims to check), ignored by git
  .learner/            the learner's own, ignored by git
```

File names are free; what links files is each file's `id`, unique across
the course. A file that does not fit is skipped or read as far as it goes,
and `drillme doctor` lists what is wrong: one bad file never stops a course.

## `state.json`

```json
{
  "format": 1,
  "mode": "team",
  "repos": [
    { "name": "tally", "path": ".", "sha": "9e3b906" },
    { "name": "books", "path": "books", "readOnly": true }
  ],
  "building": "lesson.reports",
  "stages": {
    "map": {
      "state": "approved",
      "approved": {
        "at": "2026-12-15T10:02:11.000Z",
        "by": "maintainer",
        "hash": "3f1c…",
        "files": { "map/index.md": "a41e…", "map/units/server.md": "9b02…" }
      }
    },
    "outcomes": { "state": "review" },
    "evidence": { "state": "pending" },
    "activities": { "state": "pending" },
    "build": { "state": "pending" }
  },
  "updatedAt": "2026-12-15"
}
```

- `format`: the course format. A runtime reads every format up to its own
  and refuses a newer one, saying to run `npx drillme@latest serve`.
- `mode`: `team` (a maintainer builds the course for newcomers) or `solo`
  (a learner builds it for themselves).
- `repos`: the repositories the course reads, each with its folder from
  the project's root, the commit the course was built from, and
  `readOnly` for one the learner is not expected to change. The first is
  the default repository of an anchor.
- `building`: the lesson being written now, if any; the page says so.
- `stages`: how far the authoring commands are, for each layer in the
  order it is made (`map`, `outcomes`, `evidence`, `activities`,
  `build`): `pending`, `drafting`, `review` or `approved`. An approval
  records who approved it, when, and a hash of each part of the layer, so
  a later run can name the parts edited by hand since. `build` also
  records each outcome whose lessons were approved (`outcomes`). Written
  by `drillme course stage`; the runtime does not read it.

## The map

`map/index.md` holds the overview: `project`, `title` (default "Learn to
work in <project>"), `summary`, and the kinds of entity chosen for this
project with the reason for each (`kinds`).

Each entity is a file:

```yaml
---
id: unit.server
kind: unit
title: The server
anchors:
  handle: { path: src/server.ts, symbol: handle }
  routes: { repo: tally, path: docs/api.md, marker: "## Routes" }
relates:
  - { to: unit.store, relation: records events in }
provenance: derived
---
```

- `anchors`, by name: where the entity lives in the code. `path` is inside
  its repository (`repo`, default the first). `symbol` names a definition
  (`Store.add` for a member; functions, classes, methods, Markdown
  headings, YAML keys); `marker` a line of text; neither, the file's start.
  `path: src/server.ts#handle` is short for a path and a symbol. `sha`, the
  commit the anchor was made at, lets the runtime show the code as it was
  when the code has moved.
- `relates`: the entities it relates to, with the relation in words;
  diagrams draw them.
- `provenance`: `derived` from the project, or `asserted` by a person.

## The plan

`plan/intent.md` keeps the interviews' questions and answers (project
intent, learner intent) in free Markdown, so a later run never asks again
and outcomes can cite them. An answer no one gave is marked *inferred*,
with its evidence.

An outcome is what the developer will be able to do:

```yaml
---
id: outcome.trace-event
title: Trace an event from the request to the count
depends: []
refs: [flow.record-event, unit.server]
lessons: [lesson.where-events-go]
---
```

`kind: orientation` marks the outcome a track opens with: the picture of
the system's parts and how they relate, before any part is taught;
`drillme course check` notes a track that does not open with one.

`lessons` lists the outcome's lessons in order; a lesson listed with no
file yet is shown "in preparation". The body says why the outcome
matters, then two sections, each a layer of the plan approved on its own:
`## Evidence` (the points to state, the misconceptions to probe, leading
questions, self-checks) and `## Activities` (the lessons and the form of
each activity, with its reason). A section runs to the next `## `
heading.

A track is an ordered list of groups of outcomes, for one kind of learner:

```yaml
---
id: track.contributor
title: Contributor
for: Developers who will change the service.
minutes: 20
order: 1
groups:
  - title: How an event moves
    outcomes: [outcome.trace-event]
---
```

## Lessons

```markdown
---
id: lesson.where-events-go
title: Where does an event go?
outcomes: [outcome.trace-event]
refs: [flow.record-event, unit.server, unit.store]
minutes: 8
---

A request reaches :ref[the server]{to=unit.server}, which hands it to
:ref[the store]{to=unit.store}.

:::diagram[Who talks to whom]{around=unit.store depth=2}
:::

:::code-tour[From the request to memory]
::stop{anchor=unit.server#handle}
The server's only entry point.
::stop{anchor=unit.store#add}
Nothing is saved.
:::
```

- `changes` (optional, written by update): what changed for a learner,
  `- { at: YYYY-MM-DD, what: "…" }`, newest first. A learner who read the
  lesson before an entry sees the entries since, on the lesson.
- A lesson whose anchored code changed since the build (`sha` in
  `state.json`, the working tree included) says so on the page, and
  `drillme course check` lists it: `/drillme:update` brings it up to date.
- Every paragraph, list, quote or table can be asked about. `:ref[text]{to=id}`
  names a map entity in it: the agent is told, and reviewed QnA on that
  entity is offered first.
- `:inferred[claim]{from="evidence"}` marks a claim about intent that no
  one who knows the project confirmed; the page marks it *inferred* and
  shows its evidence.
- An HTML comment (`<!-- … -->`) is not shown: the authoring commands
  leave notes for a later build in them.
- `:::diagram[title]{ids="a b c"}` draws those entities and their
  relations; `{around=id depth=n}` draws an entity and its neighbours;
  `direction=TB` lays it out top to bottom.
  `highlight="a b"` marks some of those drawn: where a lesson sits on the
  course's picture.
- `:::code-tour[title]` shows the real code, read when the page opens:
  each `::stop{anchor=entity#name}` and the note that follows it. A tour of
  one stop is `:::code-tour{anchor=entity#name}` with its note as content.
  After a stop's note, `::part{from="text" to="text"}` and the note that
  follows mark a part of its code: from the first line holding `from`
  (after the part before it, if it can) through the next line holding `to`
  (`to` left out: that one line). A stop with parts shows its notes in a
  panel beside the code: hovering a part marks it, a click shows its note.
  A part whose text is no longer in the code is not shown, and
  `drillme course check` names it. The reader can select any lines of the
  code and ask about them. `parts=none` on a stop (or on a tour of one
  stop) says it is explained as a whole; `course check` notes a stop of
  more than eight lines with neither.
- `:::stepper[title]{flow=id}` animates a flow: each `::step{at=entity
  anchor=entity#name}` and the words that follow it. The page draws the
  steps' entities (and with `flow`, the flow's neighbours) as a diagram and
  moves a token along the map's relations from step to step; `anchor`
  shows the step's code, read live.
- `:::sequence[title]`, `:::states[title]` and `:::activity[title]` draw
  behaviour, one leaf directive per element, each with its label in
  brackets and the Markdown after it as its note. Ids with a dot are map
  entities (the label defaults to the entity's title), others local names.
  `anchor=entity#name` on an element shows its code, read live.
  - sequence: `::participant[label]{id}`, `::msg[label]{from to async}`,
    `::reply[label]{from to}`; `::scenario[title]` starts a scenario, the
    messages after it its steps.
  - states: `::state[label]{id}`, `::go[event]{from to}`;
    `::scenario[title]{path="a b c"}`, a path along the transitions.
  - activity: `::start{id}`, `::end{id}`, `::do[label]{id}`,
    `::decide[question]{id}`, `::flow[branch]{from to}`; scenarios as for
    states.

  The page plays a scenario step by step, the step lit and its note (and
  code) in a panel beside; chips choose the scenario; a click on an
  element shows its note. A state or activity diagram can be driven: from
  where it stands, the moves it allows are buttons. `drillme course
  check` reports ids not in the map, edges to undeclared nodes, a path
  with no such move, an empty diagram, and (sequence) a message between
  map entities the map does not relate.
- `:::predict[question]` and `:::self-check[question]` hold a list and,
  after it, what to reveal once answered. A choice (the default): `- [x]`
  marks a right choice, and a quote under a choice says what choosing it
  shows. `{kind=order}`: an ordered list, in the right order.
  `{kind=match}`: `- left :: right`, the right pairs. The page shuffles
  orders and pairs. Nothing is scored; "Ask about my answer" opens Ask with
  the learner's answer.
- `:::find-in-code[task]{answer=entity#name}` asks the learner to find a
  place in the code with their own tools. They give it in one box (a path,
  completed from the repositories' files, `path:line`, `path#symbol`, or a
  pasted line); the agent says what that place does, whether it is the
  one, and when not, gives a hint. "Show me" reveals `answer` as live code,
  with the directive's content.
- `:::dialogue[title]{outcome=id}` opens the outcome's dialogue, on a page
  of its own (a new tab): a conversation in which the agent helps, as a
  mentor, not an examiner: it answers the learner's questions and guides
  with a few, light ones, within what the lessons read teach, on the
  outcome's `## Evidence` (its understanding target), until the learner ends it or
  every point is clear; a wrap-up says what is clear and what is worth a
  second look. Not graded. Kept on the learner's machine
  (`.learner/conversations/`); left halfway, it goes on where it stopped.
  The content is a short introduction.
- Any other directive shows a notice in its place.


### Custom widgets

A lesson form for what no other form can show: `drillme/widgets/<id>/`,
with an `index.html` that loads the runtime's bridge
(`<script src="/drillme-widget.js">`) and a `check.json`, shown in a
lesson by:

````markdown
:::widget[Move a node, see which keys move]{id=hash-ring}
```json
{ "nodes": ["a", "b", "c"], "keys": 12 }
```
What the lesson says under it.
:::
````

- The page shows it in a sandboxed frame (scripts only, no origin of its
  own, no network; the same policy is sent as its headers): it cannot
  reach the page, the agent or the network. Its files: HTML, JavaScript,
  CSS, JSON, SVG, PNG, JPEG, WebP, WOFF2; 512 KB in all.
- `window.drillme`: `start(fn)` gives the JSON (and sets the page's theme
  as CSS variables), `ready()`, `ask(text, state)` opens Ask under it,
  `emit(name, detail)` for its checks.
- `check.json`: `{ "data"?: …, "steps": [...] }`, played by
  `drillme widget check <id>` in a headless Chrome; `drillme course check`
  checks its files.

## QnA

```yaml
---
id: qna.why-in-memory
question: Why are events kept in memory only?
refs: [unit.store]
---
The answer, in Markdown.
```

A QnA shows on every lesson that shares a reference with it (by its
`refs`, the lesson's `refs`, its outcomes or its id), and in the search.
A harvested QnA also gives `anchors: [entity#symbol]`, the code its answer
rests on, as checked when it was harvested.

## Inbox

`drillme/inbox/<name>.md`: notes from learners' questions and readers'
feedback, for the people who maintain the course. `/drillme:plan` and `/drillme:update` fold each
in through their review, then remove it.

```yaml
---
id: inbox.count-survives-restart
kind: misconception          # or gap, or feedback
refs: ["outcome.trace-event", "unit.store"]
from: harvest
---
# The count survives a restart

A common mix-up: … What is true: …
```

A `misconception` is for an outcome's `## Evidence` (misconceptions to
probe); a `gap`, for the lesson that should have said it. A `feedback` note (`from:
reader`, written by "Feedback on this lesson" or "on this track" on the
page) says what did not work for a reader: its `refs` name the lesson, the
track, or `course`; update reworks the lesson, or the plan, accordingly.

## `.learner/`

The learner's own, on their machine only: `progress.json` (the track
chosen, each lesson opened and read, with the version read),
`settings.json` (the model chosen on the page, by agent) and
`conversations/` (their questions and the agent's answers, each with the
model it ran on).
