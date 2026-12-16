# Review: the gate (team) and the verifier (solo)

Every layer is reviewed before the next is built on it: the map, the
outcomes, the evidence, the activities, each outcome's lessons.

## Team: a gate in the session

The maintainer reviews here, in this session; nothing goes through a pull
request unless they choose to make one.

1. Run `course stage <stage> review` (so a run that stops here resumes at
   this gate).
2. Show the layer **as a summary that fits on one screen**, never the files
   pasted whole: for the map, the kinds with their entities (a table) and
   a diagram of the main relations; for outcomes, the tracks and their
   outcomes with what each cites; for evidence and activities, one line per
   outcome and what is most likely to be wrong. Name the files to open in
   their editor for detail, and the points you are least sure of.
3. Ask: "Approve, or tell me what to change." Changes are made, then shown
   again (only what changed). The maintainer may also edit the files
   themselves and say so: read them again before going on.
4. On approval run `course stage <stage> approved`. If the maintainer says
   to go on without reviewing ("review later"), leave the stage in
   `review`, go on, and say at the end which gates wait.

A claim the maintainer confirms or corrects is theirs: in the map set that
entity's `provenance: asserted`.

## Solo: the verifier

No one who knows the project is here: the `verifier` subagent checks the
claims against the project, without your reasoning.

1. Write the claims to check to `drillme/.work/verify/<stage>[-<id>].md`,
   numbered, each on its own line with its kind and its citation:
   - `code` — what the code does or how it is laid out ("the store keeps
     events in memory only"), with the `path#symbol` or `path:line` that
     shows it;
   - `intent` — why it is so, what matters, what is meant ("tally is meant
     for short runs"), with the evidence it rests on (a README line, a doc,
     an ADR, a commit message).
     Only claims a learner would take away; not every sentence.
2. Hand the file to the verifier _(Claude Code: the `verifier` subagent)_
   with only its path; never your drafting notes.
3. Apply its verdicts:
   - a `code` claim it finds **wrong or unsupported**: revise it against
     its finding and check it again; after two rounds, drop it and list it
     in the report;
   - an `intent` claim whose evidence **says it**: keep it, marked
     _inferred_ with its evidence — in a lesson
     `:inferred[the claim]{from="README: …"}`, in the map the entity's text
     says "inferred from …" and stays `provenance: derived`;
   - an `intent` claim whose evidence does not say it: drop it, or weaken it
     to what the evidence does say.
   - a claim it left `unchecked`: check it yourself with what it lacked
     (a git command, a file), and treat it as the verifier would.
4. Run `course stage <stage> approved --by verifier`, and tell the learner
   in one line what was checked and what was dropped.

The plan's layers (outcomes, evidence, activities) are the learner's
intent applied to the map: they are not sent to the verifier; approve them
with `--by learner` after showing the learner a short summary they may
correct (no wait for an answer if they said to run through).
