---
name: stop
description: Stop the local web server of this project's drillme course, wherever it was started (this session, another one, a terminal).
disable-model-invocation: true
---

# /drillme:stop

1. If this session started the server in a background shell, stop that
   shell.
2. Run, from the session's folder:

   ```
   "${CLAUDE_PLUGIN_ROOT}/scripts/drillme" stop
   ```

   It stops every `drillme serve` of this course on this machine, and
   nothing else: no other program, no other course's server.
3. Say what it said, in one line. `/drillme:serve` starts it again.
