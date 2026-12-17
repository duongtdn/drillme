# The plan

Backward design, three layers, each pointing at map ids and each
reviewed before the next is written:

```
outcome      what the developer can do            "trace an event from request to count"
 └ evidence    signs they understood                points to state, misconceptions to
                                                     probe, leading questions, self-checks
    └ activity   how it is taught                    prose, diagram, code tour, …, each
                                                     with the reason for its form
```

Nothing is graded: the evidence lets the agent know when a point is
understood and lead the learner to find a misconception themselves.

Everything lives in `drillme/plan/`: `intent.md` (the interviews),
`tracks/<id>.md`, and one file per outcome, `outcomes/<id>.md`, whose
evidence and activities are its sections `## Evidence` and
`## Activities` (each layer is approved apart; the runtime hashes them
apart).

## Outcomes

### The approach: the whole first, then each part

A reader new to a codebase cannot place a detail until they have the
picture it belongs to. Every track leads them in the same way:

```
1. The picture        an orientation outcome: the parts (or layers) of the
                      system and how they relate; no code yet
2. One part at a time groups in the order the picture suggests (from the
                      outside in, or along the data's path), each part
                      placed on the picture again
3. Deeper in a part   within a part: what it is for → how it works → the
                      real code → the cases that matter
```

- **The orientation outcome** (`kind: orientation`) opens every track; the
  tracks share it unless their pictures differ. Its title says what the
  reader can do: "Explain the parts of <project> and how they relate".
  Its `refs` are the entities of the picture: the few parts (five to nine)
  a newcomer must tell apart, at one level of detail, from the map's
  overview (`map/index.md`). A large system may need two: the whole, then
  the layers inside the main part.
- **Each later outcome belongs to a part of the picture** and says which.
  Its first lesson places it there; its lessons go from the concept to the
  code, never the reverse.
- `course check` notes a track that does not open with an orientation
  outcome.

### The plan interview (team)

Short and targeted: only what the map cannot tell. Choose the questions
from the map; each with suggestions. Typically:

1. **Who are the newcomers?** Distinct kinds of newcomer (a backend
   developer, a data scientist, an SRE) get distinct tracks; default one.
2. **What must each be able to do in their first weeks?** Suggest outcomes
   from the map (the flows they will change, the tasks the history shows
   most often).
3. **What should they not touch, or learn later?**

Record each question and answer in `plan/intent.md` under
`## Learner intent`. Solo: the learner's answers are already there; their
intent is the track.

### Tracks

A track is an ordered list of groups of outcomes for one kind of
learner; outcomes and lessons are shared between tracks. Groups follow the
project's structure (chosen per project, like the taxonomy):

```yaml
---
id: track.contributor
title: Contributor
for: Developers who will change the service.
minutes: 40
order: 1
groups:
  - title: How an event moves
    outcomes: [outcome.trace-event]
  - title: Reporting
    outcomes: [outcome.add-metric]
---
```

### Outcome files

```yaml
---
id: outcome.trace-event
title: Trace an event from the request to the count
depends: []
refs: [flow.record-event, unit.server, unit.store]
lessons: []
---

Why: newcomers change the server first (intent: "what must they do first");
it rests on flow.record-event and unit.store.
```

The orientation outcome adds `kind: orientation`:

```yaml
---
id: outcome.the-picture
kind: orientation
title: Explain the parts of tally and how they relate
depends: []
refs: [unit.server, unit.store, unit.report]
lessons: []
---
```

- A title says what the developer **can do** ("Add a metric to the
  report", not "The report").
- `depends`: the outcomes it builds on. They order the build and give the
  agent context; they are never shown as prerequisites.
- The text cites the intent answer and the map entities it comes from.
- `lessons` stays empty until the activities.
- A handful of outcomes per track (three to eight), the orientation
  outcome first: the reader has the picture in ten to fifteen minutes.

Run `course check`, then the gate (`gates.md`).

## Evidence

Add to each outcome file:

```markdown
## Evidence

Understanding target:
- Events live in memory only (unit.store#add); a restart loses them.
- The server checks one thing: an event needs a name (unit.server#handle).

Misconceptions to probe:
- "The count is stored on disk": ask what happens on a restart.

Leading questions:
- Where would you add a check that the name is short?

Self-checks (optional):
- Order the steps of recording an event.
```

Every point cites the map; a misconception is one a newcomer plausibly
holds (the surveys and the interview say which). Then the gate.

## Activities

Add to each outcome file the lessons that teach it, in order, each with
its activities and **the reason for each form**:

```markdown
## Activities

### lesson.where-events-go — Where does an event go? (8 min)
- diagram {ids="unit.server unit.store unit.report" highlight="unit.server
  unit.store"}: where this sits — the picture again, this lesson's parts
  marked.
- prose: the path in two sentences — the reader needs the whole first.
- diagram {around=unit.store depth=2}: who talks to whom — structure, not time.
- code tour: unit.server#handle, unit.store#add — the real code is short.
- stepper {flow=flow.record-event}: the request step by step — it happens
  over time.
- find-in-code {answer=unit.server#handle}: where the name is checked — the
  learner finds their way.
- dialogue: talk the outcome through — the last lesson of the outcome.
```

and list the lesson ids in the outcome's `lessons` frontmatter.

The orientation outcome's lessons: the picture (a diagram of its `refs`,
`direction` as the system reads), what each part is for in a sentence or
two, how they relate (the relations the arrows carry), and one flow walked
across the parts (a stepper) so the picture moves; no code tour yet, a
predict or a self-check (match the parts to their roles) to make the
reader use it. Every later lesson opens with the picture, its parts
marked (`highlight`).

**Form follows knowledge.** Animation (a stepper, a behaviour diagram) only
for knowledge with a time dimension (a flow, a state change, an order of
steps); interaction
(predict, self-check, find-in-code) only where the learner must predict or
manipulate to understand; everything else is text, a static diagram, the
code. A lesson is 5 to 15 minutes; one outcome may take one to three.

**Behaviour diagrams** for what happens over time, each played scenario by
scenario with a note per step:
- **sequence** — who calls whom, in what order, what comes back: a
  request through the parts, a protocol, a callback;
- **states** — the lifecycle of one thing: its states and the events that
  move it (a job, an order, a connection); the reader can drive it;
- **activity** — a process with branches: decisions and what each way
  does (validation, a retry policy, an algorithm's cases); the reader can
  drive it, choosing at each decision.

A stepper shows *where* a flow goes on the picture of the parts; a
sequence shows the calls between them. Choose the one the outcome needs,
not both.

**What the runtime draws today:** prose (every paragraph can be asked
about), diagram, code tour, stepper, sequence, states, activity, predict, self-check (choice, order,
match), find-in-code, and a dialogue per outcome (the agent leads it on the
outcome's evidence: plan one where talking it through helps, typically at
the end of the outcome's last lesson).

**A custom widget** is the escape hatch, for what the learner must
manipulate to understand and no form above can show (a hash ring whose
nodes they move, a scheduler whose clock they step; a state machine is a
`states` diagram, which the reader can drive). Plan one only with its reason, naming the forms that do not fit
and why:

```markdown
- widget {id=hash-ring}: move a node, see which keys move — a stepper
  plays one fixed sequence, and the point is what the learner's own move
  changes.
```

A widget costs a build, a check and a review, and its code is
maintained with the course: most lessons need none. A form the runtime does not draw is
written as prose in the lesson, with a note for a later build to replace it
(see `build.md`).

Then the gate.
