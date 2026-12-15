---
id: unit.server
kind: unit
title: The server
anchors:
  handle: { path: src/server.ts, symbol: handle }
relates:
  - { to: unit.store, relation: records events in }
provenance: derived
---

Turns requests into store calls.
