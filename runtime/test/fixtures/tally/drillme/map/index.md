---
project: tally
title: Learn to work in tally
summary: A tiny service that counts named events in memory. Lessons read the real code, and the agent answers your questions from it.
kinds:
  - kind: unit
    reason: The service is three files; each is a unit a newcomer changes.
  - kind: flow
    reason: One flow matters, an event from the request to the count.
---

# tally

tally counts named events. The server takes requests, the store keeps
events in memory, and a script reports totals.
