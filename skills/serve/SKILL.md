---
name: serve
description: Start the local web server of this project's drillme course and give its URL.
argument-hint: "[--port <n>]"
disable-model-invocation: true
---

# /drillme:serve

Arguments: `$ARGUMENTS`

1. If `drillme/state.json` is missing in the session's folder, say there
   is no course here yet and that `/drillme:init` builds one; stop.
2. Start the server in the background *(Claude Code: a background
   shell)*, from the session's folder:

   ```
   "${CLAUDE_PLUGIN_ROOT}/scripts/drillme" serve $ARGUMENTS
   ```

   With no `--port`, it serves on 4320; if that port is taken it says so:
   start it again with `--port 0` (any free port).
3. Wait until its output says the course is ready (a few seconds; the
   first run may download the runtime) and give the user the URL it
   prints, with its token: the page needs it. If it stops instead, give
   what it says is wrong and what to do (its `doctor` checks Node, tmux,
   the coding agent and whether it trusts this folder).
4. Say it runs until stopped, and how: it stops with the session, or by
   stopping that background shell.
5. Run `"${CLAUDE_PLUGIN_ROOT}/scripts/drillme" course check`: if it says
   the code a lesson names changed since the build, that learners' notes
   or feedback wait in the inbox, or that a track does not open with an
   orientation outcome, say so in one line and suggest `/drillme:update`.
