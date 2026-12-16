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

:::stepper[One event, step by step]{flow=flow.record-event}
::step{at=flow.record-event}
A client sends `POST /events` with a name.
::step{at=unit.server anchor=unit.server#handle}
The server checks the name, and nothing else.
::step{at=unit.store anchor=unit.store#add}
The store appends the event to its list. Nothing is saved.
:::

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

:::find-in-code[Where is an event's name checked?]{answer=unit.server#handle}
In :ref[the server]{to=unit.server}'s `handle`: it refuses an event with no
name, before the store sees it. A check on the name's length goes there too.
:::

:::dialogue[Talk it through]{outcome=outcome.trace-event}
You traced one event from the request to the count. Now say it in your own
words.
:::
