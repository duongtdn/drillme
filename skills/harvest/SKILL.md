---
name: harvest
description: Go through what a learner's questions and dialogues in this project's drillme course could give the course (QnA, common mix-ups, lesson gaps), and write the ones the learner chooses into the course.
disable-model-invocation: true
---

# /drillme:harvest

The terminal form of the page's "What I asked". The learner's
conversations stay in `drillme/.learner/`; harvest rewrites what is worth
keeping (about the topic, never about the person), and the learner chooses
what is written into the course. drillme writes files, never git: the
learner commits and shares as their team does.

All steps run `"${CLAUDE_PLUGIN_ROOT}/scripts/drillme" harvest …` from the
session's folder (below, `drillme harvest`).

1. If `drillme/state.json` is missing, say there is no course here yet and
   that `/drillme:init` builds one; stop.
2. `drillme harvest list`. It ends with the conversations not harvested
   yet, if any. A dialogue's wrap-up may list points **not in the lessons
   yet** (`notTaught`): each, unless a lesson not read yet teaches it, is
   a lesson gap.
3. **Harvest those** (one by one; say so as you go): `drillme harvest
   material <source>` gives the rules and the conversation. Follow the
   rules: read the code each QnA rests on and check it, read only and
   change nothing. Write the JSON it asks for to a file in a temporary
   folder, outside the project, and keep it with `drillme harvest put
   <file>`.
4. `drillme harvest list` again, and show every candidate not sent, one
   card each: its kind (QnA, a common mix-up, a lesson gap), where it came
   from, its title and text, its check (a QnA: checked against the code, or
   what could not be confirmed), whether it is included, and where it would
   go (QnA: `drillme/qna/`; a mix-up or a gap: `drillme/inbox/`, for the
   next plan or update). A mix-up starts left out: the learner chooses.
   Nothing to show: say so; stop.
5. Ask the learner which to include or leave out, and what to change.
   Apply it with `drillme harvest edit <source> <id> --include |
   --leave-out | --title "…" | --text "…"`. Keep the rewrite about the
   topic: if an edit puts the learner's person or machine in, say so.
6. Before sending, say exactly what will be written (the files, in
   `drillme/`) and that nothing is committed. On the learner's yes,
   `drillme harvest send`, and give the files it wrote and the commit
   message it suggests.
