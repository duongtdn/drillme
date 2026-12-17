# The build: lessons, one outcome at a time

Lessons are written in learning order so the course can be opened as soon
as the first one is ready: outcomes ordered by `depends`, then by the
first track's order. One outcome's lessons at a time.

## For each outcome

1. Skip an outcome whose lessons are written and approved (`course status`
   lists the approved ones).
2. For each of its lessons, in order:
   1. `course building <lesson id>` (the page says it is being written).
   2. Read the outcome (its evidence and activities), the map entities it
      cites, and **the code its anchors point at**: write from the code,
      not from memory of the map.
   3. Write `drillme/lessons/<name>.md` (format below).
   4. `course check`; fix every error in the lesson.
3. `course building none`.
4. **The first lesson ready:** start the server (below) and give the URL,
   once in the run.
5. Review the outcome's lessons (`gates.md`): team, the maintainer reads
   them **on the page** (give the lesson URLs: `<server>/lesson/<id>`),
   then `course stage build approved --outcome <id>`; solo, the verifier on
   the lessons' claims, then the same command with `--by verifier`.
6. When every outcome is approved: `course stage build approved`.

## A lesson

```markdown
---
id: lesson.where-events-go
title: Where does an event go?
outcomes: [outcome.trace-event]
refs: [flow.record-event, unit.server, unit.store]
minutes: 8
---

An event is never written to a file. A request reaches :ref[the
server]{to=unit.server}, which hands it to :ref[the store]{to=unit.store};
the store keeps it in memory.

:::diagram[Who talks to whom]{around=unit.store depth=2}
:::

:::code-tour[From the request to memory]
::stop{anchor=unit.server#handle}
The server's only entry point: it checks the name and nothing else.
::stop{anchor=unit.store#add}
`add` pushes the event into a map. Nothing is saved.
:::
```

- **Lead the reader in** (the approach in `plan.md`):
  - A lesson after the orientation **opens with where it sits**: the
    orientation's picture, its parts marked, and one sentence that says
    which part this is and what it is for.

    ```markdown
    :::diagram[Where this sits]{ids="unit.server unit.store unit.report" highlight="unit.store"}
    :::
    ```
  - Then **the concept before the mechanism, the mechanism before the
    code**: what the part is for, in words a newcomer has; how it works,
    with a diagram or a stepper; then the real code (a code tour); then
    the cases that matter. Never open with code.
  - Bring in **one new idea at a time**; name each new term and tie it to
    the picture before using it.
  - End with **what to take away**, in two or three sentences, and what
    comes next on the picture.
- **Write for a developer new to this code**, not new to programming:
  concrete, one idea per paragraph, the *why* along with the *what*.
  - Short sentences that still carry the whole point.
  - Everyday words; a term of the project is explained the first time it
    appears, or named with `:ref` to its map entity.
  - Paragraphs of at most about three sentences.
  - Every paragraph can be asked about: keep each self-contained enough
    to be a good question's context.
- **Name map entities** with `:ref[words]{to=<id>}`: the agent answering a
  question is told, and reviewed QnA on them shows first.
- **Never copy code into a lesson**: a code tour reads it live from the
  project (`::stop{anchor=<entity>#<anchor>}`, a note after each stop). A
  stop needs an anchor in the map: add one to the entity if needed (and
  check it). A few lines of code in a code block only for what is not in
  the project (a command to run, a shape to compare).
- **Notes beside the code.** A stop of more than about eight lines that
  does two or more things gets parts: after the stop's own note (what the
  whole does, one or two sentences), each `::part{from="<text>"
  to="<text>"}` and its note. The page then splits: the code, and a panel
  where the reader clicks a part to read its note.
  ```markdown
  ::stop{anchor=unit.server#handle}
  The server's only entry point.
  ::part{from="if (!body.name)"}
  No name: it throws, before anything is recorded.
  ::part{from="store.add(" to="return 1"}
  It hands the event to the store, and answers 1.
  ```
  - A part is one idea, not one statement: two to five parts a stop, in
    the code's order. Lines no part covers are fine; the reader can select
    any lines and ask about them.
  - `from` and `to` are text from the first and last lines of the part,
    found in the stop's code: choose a distinctive piece that will survive
    small edits (`store.add(`, not `}` or `return`). `to` left out: one
    line. `course check` names a part whose text is not found.
  - A part's note is a claim like any other: checked against the code.
  - A long stop that does one thing is explained as a whole:
    `::stop{anchor=… parts=none}`. `course check` notes a stop of more
    than eight lines with neither parts nor `parts=none`.
- **Diagrams** draw the map: `{around=<id> depth=1|2}` or `{ids="a b c"}`;
  `direction=TB` top to bottom; `highlight="a b"` marks parts of what is
  drawn. A diagram that needs a relation the map
  lacks: add the relation to the map.
- **Intent** a person did not confirm (solo, or a team answer skipped) is
  marked: `:inferred[the claim]{from="README: …"}`.
- **A stepper** for a flow over time (the activities say which): its steps
  written like a code tour's stops, each at a map entity, with the code
  when it helps. The page draws the entities as a diagram and moves a token
  along the map's relations from step to step: consecutive steps should be
  related in the map (`course check` warns otherwise: add the relation).

  ```markdown
  :::stepper[One event, step by step]{flow=flow.record-event}
  ::step{at=flow.record-event}
  A client sends `POST /events` with a name.
  ::step{at=unit.server anchor=unit.server#handle}
  The server checks the name, and nothing else.
  ::step{at=unit.store anchor=unit.store#add}
  The store appends the event. Nothing is saved.
  :::
  ```

- **Behaviour diagrams** (the activities say which): `:::sequence`,
  `:::states`, `:::activity`. One leaf directive per element, its label in
  brackets, the note after it (one or two sentences: what happens, why it
  matters). Ids with a dot are map entities (the label defaults to the
  entity's title); ids without one are local names. Anchor the code
  wherever the code does the step; a client, a person or time passing has
  none.

  ```markdown
  :::sequence[One request, in order]
  ::participant[A client]{id=client}
  ::scenario[Usual path]
  ::msg[POST /events]{from=client to=unit.server anchor=unit.server#handle}
  The only entry point.
  ::msg[add(event)]{from=unit.server to=unit.store anchor=unit.store#add}
  Appended in memory: nothing is saved.
  ::reply[1]{from=unit.server to=client}
  ::scenario[No name]
  ::msg[POST /events]{from=client to=unit.server}
  ::reply[throws]{from=unit.server to=client}
  It throws before the store is reached.
  :::
  ```

  - sequence: `::participant[label]{id}` (optional: a message's ends are
    drawn anyway), `::msg[label]{from to anchor}` (`async` for a message
    not waited on), `::reply[label]{from to}`; `::scenario[title]` starts
    a scenario, its messages after it, in order.
  - states: `::state[label]{id anchor}`, `::go[event]{from to anchor}`
    (a transition; `from` = `to` loops), `::scenario[title]{path="a b c"}`.
  - activity: `::start{id}`, `::end{id}`, `::do[label]{id anchor}`,
    `::decide[question]{id}`, `::flow[branch]{from to anchor}`,
    `::scenario[title]{path="…"}`.
  - A scenario's path follows the transitions or flows declared. Two or
    three scenarios: the usual path, then the ones a newcomer gets wrong
    (an error, a retry). In a state or activity diagram, write a note on
    every transition and branch, even those no scenario takes: the reader
    who drives it reads them.
  - Each message, transition and branch is a claim about the code (the
    call is made, the event moves it to that state, the condition is the
    one tested): checked with the lesson's other claims.
  - Keep one diagram to one idea: five to nine participants, states or
    actions at most; a bigger one is two diagrams.

- **A predict** before the explanation, **a self-check** after it. Every
  choice is plausible; each wrong one is a misconception from the
  evidence, with a quote saying what it shows and why it is wrong; `[x]`
  marks the right one; the text after the list is revealed once answered.
  Nothing is scored.

  ```markdown
  :::predict[The server restarts. What does `GET /count` say?]
  - The count from before the restart
    > Only true if the count were stored; it is kept in memory.
  - [x] Zero, for every name
  - An error
    > Nothing fails: the store is just empty.

  A restart loses every event: :ref[the store]{to=unit.store} lives in memory.
  :::

  :::self-check[Put the steps back in order]{kind=order}
  1. The client posts an event.
  2. The server checks its name.
  3. The store appends it.
  :::

  :::self-check[Match each part to its job]{kind=match}
  - :ref[the server]{to=unit.server} :: checks the event
  - :ref[the store]{to=unit.store} :: keeps it in memory
  :::
  ```

  A self-check without `kind` is a choice, like a predict. An order is
  written in the right order and a match with its right pairs: the page
  shuffles them.
- **A find-in-code** where the learner should learn to find their way:
  a task "where does X happen?", the place in `answer` (never shown before
  the learner tries; "Show me" reveals it), and after it what the place
  shows. The learner searches with their own tools; the agent judges the
  place they give and hints, never tells.

  ```markdown
  :::find-in-code[Where is an event's name checked?]{answer=unit.server#handle}
  In :ref[the server]{to=unit.server}'s `handle`: it refuses an event with
  no name, before the store sees it.
  :::
  ```

- **A dialogue**, one per outcome, where its activities place it
  (typically at the end of the outcome's last lesson): the page opens a
  conversation in which the agent leads the learner, Socratically, through
  the outcome's evidence (its points and misconceptions), and wraps up. The
  outcome's `## Evidence` is its target: write it well. The content is a
  short introduction.

  ```markdown
  :::dialogue[Talk it through]{outcome=outcome.trace-event}
  You traced one event from the request to the count. Now say it in your
  own words.
  :::
  ```

- **A custom widget**, only where the activities plan one with its reason
  (`plan.md`). Write it, then check it, as "A custom widget" below says.

  ````markdown
  :::widget[Move a node, see which keys move]{id=hash-ring}
  ```json
  { "nodes": ["a", "b", "c"], "keys": 12 }
  ```
  Each key belongs to the first node clockwise: :ref[the ring]{to=unit.ring}.
  :::
  ````

- **A form the runtime does not draw** (`course check` warns) is written
  as prose that does the same job as well as text can, preceded by a
  comment for a later build:
  `<!-- planned: :::name{…}; written as prose until the runtime draws it -->`.
- The evidence guides the text: state the understanding target's points,
  and meet each misconception head on or with a question that leads the
  reader to see it. Every point of the target is taught by one of the
  outcome's lessons, in words the reader can find again: the dialogue asks
  only what the lessons taught, and reports the rest as a gap. Before
  leaving an outcome, go down its target and name the lesson that states
  each point.
- `minutes`: an honest reading time.

## A custom widget

A widget is a folder, `drillme/widgets/<id>/`, whose `index.html` the page
shows in a **sandboxed frame**: its scripts run, but it has no origin of
its own and no network. It cannot reach the page, the agent or anything
online: bundle everything it needs (no CDN, no fetch), in at most 512 KB.
Plain HTML, CSS and JavaScript; an SVG drawing is often enough.

Its page loads the bridge, then talks only through `window.drillme`:

```html
<script src="/drillme-widget.js"></script>
<script>
  drillme.start((data) => {          // the JSON of the directive
    draw(data);
    drillme.ready();                 // drawn and answering input: say so
  });
  // on a move the lesson cares about:
  drillme.emit('moved', { node: 'b', keysMoved: 3 });   // for its checks
  // a button "Ask about this state":
  drillme.ask('Why did only these keys move?', { nodes, owner });
</script>
```

- **Theme:** the page's CSS variables are set on the widget's root, and
  follow the light and dark themes: use `var(--text)`, `var(--surface)`,
  `var(--surface-2)`, `var(--border)`, `var(--muted)`, `var(--mint)`,
  `var(--mint-text)`, `var(--font)`, `var(--mono)`; never fixed colors.
- **Size:** the frame takes the widget's height; keep it under 600 px and
  fluid in width (the column is about 760 px, less on a phone).
- **Accessible:** real buttons, keyboard as well as the mouse, text for
  what color shows.
- **`ask`** opens Ask under the widget, with the learner's words and the
  state you pass: offer it where a learner would wonder why.

Every widget has a **`check.json`**: the steps that show it responds as
the lesson says, played in its frame.

```json
{ "steps": [
  { "click": "#node-b" },
  { "drag": ["#node-b", 60, 0] },
  { "expect": { "event": "moved", "detail": { "node": "b" } } },
  { "expect": { "text": ["#moved", "3 keys"] } },
  { "shot": "after-move" }
] }
```

Steps: `click`, `fill` [selector, text], `press` (a key), `drag`
[selector, dx, dy], `wait` (ms), `expect` an `event` (with a `detail` it
must hold) or a `text` [selector, what it contains], `shot` (a
screenshot). `data` (optional) replaces the lesson's data.

Then:

1. `"${CLAUDE_PLUGIN_ROOT}/scripts/drillme" widget check <id>`: the files
   (the bridge, no outside address, the size, a `check.json`), then a run
   in a headless Chrome when one is on the machine: ready within five
   seconds, no script error, every step passing; screenshots in
   `drillme/.work/widgets/<id>/` (first, each `shot`, last, dark). Fix
   until it passes. No browser: say the run was skipped, and that
   `DRILLME_CHROME` can name one.
2. Hand the widget to the `widget-checker` subagent *(Claude Code: the
   `widget-checker` subagent)* with only its id, the lesson file, and the
   activity's line from the plan. It looks at the screenshots and judges
   whether the widget shows what the activity says. Apply its findings,
   then check again.
3. It is then reviewed with its lesson (`gates.md`): team, the maintainer
   tries it on the page.

## The server

Start it once, when the first lesson is ready, in the background
*(Claude Code: a background shell)*:

```
"${CLAUDE_PLUGIN_ROOT}/scripts/drillme" serve --port 0
```

Its output gives the course's URL (with its access token) once it is
ready: give that to the user. If it stops with a problem (`drillme
doctor` checks: Node, tmux, the agent, trust of this folder), say what it
says to do and go on building: the lessons are files, and
`/drillme:serve` starts the server later. The page follows the files: no
restart is needed as lessons are written.

## Rebuilding planned forms

A course built before the runtime drew a form holds `<!-- planned: … -->`
notes, and prose in their place. `course check` lists, per lesson, the
planned forms the runtime now draws. For each such lesson, outcome by
outcome: replace the note and the prose written in its place with the form
(following the outcome's activities; the prose's points move into the
form's steps, choices and reveal), run `course check`, then review the
outcome's lessons as in the build (team: the gate on the page; solo: the
verifier), and `course stage build approved --outcome <id>` again.

