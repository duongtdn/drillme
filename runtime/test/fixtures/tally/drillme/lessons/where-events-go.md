---
id: lesson.where-events-go
title: Where does an event go?
outcomes: [outcome.trace-event]
refs: [flow.record-event, unit.server, unit.store]
minutes: 8
---

An event is never written to a file. A request reaches :ref[the server]{to=unit.server},
which hands it to :ref[the store]{to=unit.store}; the store keeps it in memory.

:::diagram[Who talks to whom]{around=unit.store depth=2}
:::

The server checks one thing only: an event needs a name.

- `POST /events` records one event.
- `GET /count` tells how many, by name.

:::code-tour[From the request to memory]
::stop{anchor=unit.server#handle}
The server's only entry point. It throws when the name is missing.
::stop{anchor=unit.store#add}
The store appends to a list per name. **Nothing is saved**: a restart loses every event.
:::

:::predict{id=q.restart}
:::
