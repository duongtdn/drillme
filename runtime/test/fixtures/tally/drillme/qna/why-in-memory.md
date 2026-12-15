---
id: qna.why-in-memory
question: Why are events kept in memory only?
refs: [unit.store]
---

tally is a counter for short runs; `Store` keeps a `Map` of lists and
writes nothing. A restart starts from zero.
