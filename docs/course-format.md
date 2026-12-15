# The course format

What a course folder holds, as the runtime reads it: format 1. The
authoring commands write it; a person may read and edit it as plain
Markdown. Every file but `state.json` is Markdown with YAML frontmatter.

```
drillme/
  state.json
  map/index.md
  map/<kind>/<entity>.md
  plan/outcomes/<outcome>.md
  plan/tracks/<track>.md
  lessons/<lesson>.md
  qna/<qna>.md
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

`lessons` lists the outcome's lessons in order; a lesson listed with no
file yet is shown "in preparation". The body holds the evidence (the
points to state, the misconceptions to probe) and the activities, for the
agent.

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

- Every paragraph, list, quote or table can be asked about. `:ref[text]{to=id}`
  names a map entity in it: the agent is told, and reviewed QnA on that
  entity is offered first.
- `:::diagram[title]{ids="a b c"}` draws those entities and their
  relations; `{around=id depth=n}` draws an entity and its neighbours;
  `direction=TB` lays it out top to bottom.
- `:::code-tour[title]` shows the real code, read when the page opens:
  each `::stop{anchor=entity#name}` and the note that follows it. A tour of
  one stop is `:::code-tour{anchor=entity#name}` with its note as content.
- Other directives (`predict`, `stepper`, `self-check`, `find-in-code`,
  `dialogue`) are activities of later versions; this runtime shows a
  notice in their place.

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

## `.learner/`

The learner's own, on their machine only: `progress.json` (the track
chosen, each lesson opened and read, with the version read) and
`conversations/` (their questions and the agent's answers).
