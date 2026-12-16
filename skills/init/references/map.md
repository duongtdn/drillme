# The map

The map is what a newcomer must navigate and reason about to work here,
at module granularity: units, then meaningful top-level modules, then a
few key files. Deeper detail is left to the agent that reads the code
when a learner asks. One Markdown file per entity, in
`drillme/map/<kind>/<name>.md`, with an overview in `drillme/map/index.md`.

## 1. Size, then survey

1. Run `course size --json`. It lists each repository (size, languages,
   modules, manifests, docs, activity) and proposes **survey units** of
   comparable weight, eight at most.
2. Adjust the proposal so each unit is something one person could explain:
   keep together what belongs together (a folder of spikes, a package and
   its tests), split what is two subjects. Units already surveyed have a
   file in `drillme/.work/survey/`: skip them (a resumed run).
3. Start one **explorer** per unit, all at once _(Claude Code: the
   `explorer` subagent, every call in one message so they run in
   parallel)_. Give each: the unit's name and paths, the project's
   repositories, the survey file to write (`drillme/.work/survey/<unit
   name as a slug>.md`), and in solo mode the learner's intent.
4. Read every survey. A survey that is missing or thin: survey that unit
   again, or read it yourself.

## 2. The taxonomy

Choose the **kinds** of entity this project has, answering: _what must a
newcomer navigate and reason about to work here?_ There is no fixed list.
Lenses against blind spots (never a schema): **structure** (what the parts
are), **behaviour** (what happens over time: flows, lifecycles, jobs),
**vocabulary** (the project's words), **how work is done** (build, test,
release, review, conventions), **history** (decisions, what was tried).
Examples: a workspace of repositories → repos, data flows, vocabulary,
the work process, decisions; a library → public API, extension points,
invariants; services → services, events, environments, ownership.

Keep the kinds few (three to six) and each with a reason. Write them in
`map/index.md`:

```yaml
---
project: tally
title: Learn to work in tally
summary: A small service that counts named events, in memory.
kinds:
  - kind: unit
    why: The three parts a change touches; everything else is glue.
  - kind: flow
    why: An event's path from request to count is what newcomers get wrong.
---
```

and below it a short overview of the project (what it is, its parts, how
they connect).

**Team:** show the kinds with their reasons and a few example entities of
each, and ask the maintainer to confirm, before writing any entity.

## 3. The interview (team) or the inference (solo)

The surveys end with **what the code cannot tell**. Pick the questions
whose answer changes the map or what a newcomer must learn: what matters
most, what is off-limits or legacy, why a surprising choice was made,
which parts are owned by whom, what a newcomer usually gets wrong.

- **Team:** ask them one at a time, each with your best guess from the
  evidence as a suggestion; a handful, not twenty. The maintainer may say
  "skip". Record each question and answer in `plan/intent.md` under
  `## Project intent`, and mark what the answers confirm as `asserted`.
- **Solo:** infer the answers from public evidence (README, CONTRIBUTING,
  docs, ADRs, tests, history and churn, issue and PR titles if the
  project's host is reachable) and record each in `plan/intent.md` with
  its evidence and the word _inferred_. Ask the learner nothing here.

## 4. The entities

One file per entity, `map/<kind>/<name>.md`, id `<kind>.<name>`:

```yaml
---
id: unit.server
kind: unit
title: The server
anchors:
  handle: { path: src/server.ts, symbol: handle }
  routes: { repo: tally, path: docs/api.md, marker: "## Routes" }
relates:
  - { to: unit.store, relation: "records events in" }
provenance: derived
---

What it is and why it is so, in a few sentences: what a newcomer must know
before touching it. Claims cite the code; intent says where it comes from.
```

- **Anchors** point at a definition (`symbol`, dotted for a member:
  `Store.add`) or a line of text (`marker`), never at line numbers. Name
  them for what they show (`handle`, `add`); code tours use
  `<entity id>#<anchor name>`. Anchor what a lesson would show: an entry
  point, the core of a mechanism, a config that matters.
- **Relates** with a relation in words, read as "this entity
  <relation> that one"; diagrams draw them.
- **YAML:** quote a value with a comma, a colon or a `#` in it
  (`relation: "reads, then writes"`); a heading used as a `symbol` is its
  text as written (`symbol: "Step 3.5 — Check"`).
- **Provenance:** `derived` (from the project; update may revise it) or
  `asserted` (a person said so; update asks again before changing it).
- Granularity: a newcomer's working set, typically 15 to 40 entities. When
  in doubt, leave it to the code.

## 5. Check, then review

Run `course check` and fix every error (an anchor not found, a relation to
nothing). Then the map's review, per `gates.md`: team, the maintainer's
gate; solo, the verifier on the map's claims (each entity's anchors and
the claims in its text).
