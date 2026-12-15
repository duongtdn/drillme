---
id: outcome.trace-event
title: Trace an event from the request to the count
depends: []
refs: [flow.record-event, unit.server, unit.store]
lessons: [lesson.where-events-go]
---

## Evidence
- States that events live in memory only, and are lost on restart.
- Misconception to probe: "the count is stored".

## Activities
- Prose and a diagram: the path is structure, not time.
- A code tour of `handle` and `Store.add`: the real code.
