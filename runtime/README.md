# drillme (runtime)

The npm package `drillme`: the local server and web pages of a drillme
course. A course lives in a project's `drillme/` folder; in that project:

```sh
npx drillme serve
```

and open the link it prints. Lessons read the project's real code; any
paragraph can be asked about, and your own coding agent answers from the
code.

**Status:** in development, not published yet.

To build a course, or change one, use the Claude Code plugin: see
[the repository's README](https://github.com/duongtdn/drillme#readme).

## What it needs

- Linux or WSL2 (the agent link does not run on macOS or Windows yet).
- Node 22 or later, and tmux 3.2a or later.
- A coding agent, installed and logged in: Claude Code today. The course
  names no agent; each learner uses their own.
- git, to show which commit the code is read at.

drillme installs none of them. `npx drillme doctor` checks each and says
what to do; `serve` runs it first and stops only for what it cannot do
without (Node, Linux, tmux, the course itself). Without an agent the lessons
still read: only asking is off.

The first time the agent works in a project folder it asks whether to trust
it, in a terminal, which the web cannot answer: run `claude` once in the
project's folder and choose "Yes, I trust this folder".

## Commands

```
drillme serve [--dir <project>] [--port <n>] [--agent <id>]
drillme doctor [--dir <project>] [--agent <id>]
drillme stop [--dir <project>]
```

`serve` first stops a server of the same course already running, so it
also restarts one; `stop` stops it, wherever it was started. Both find it
by its command line (`drillme serve` for that folder) and touch nothing
else.

- `--dir`: the folder that holds `drillme/` (default: the current one).
- `--port`: the port on 127.0.0.1 (default 4320; `0` for any free one).
- `--agent`: the agent (`claude-code`); else `agent` in
  `~/.config/drillme/config.json`; else the one installed.

## The model

The page's header chooses the model for new questions and dialogues: the
agent's own default, or one of the agent's models (Claude Code: Opus,
Sonnet, Haiku, which follow the newest of each). A conversation keeps the
model it started on. To offer other models, list them by agent in
`~/.config/drillme/config.json`:

```json
{ "models": { "claude-code": ["opus", { "id": "claude-sonnet-5-5", "label": "Sonnet 5.5" }] } }
```

## What stays on your machine

Your progress and your questions are kept in `drillme/.learner/`, which
must be ignored by git (`doctor` warns when it is not). The server listens
on 127.0.0.1 only, and its pages need the link's key. The agent answers
from the project's files in read-only mode: it may read and search, and
nothing else.

## Working on it

```sh
pnpm install
pnpm check        # typecheck, lint, tests, build, pack
pnpm build && node bin/drillme.js serve --dir test/fixtures/<a project with a course>
pnpm dev:web      # the web with hot reload, against a server on port 4320
```

For `pnpm dev:web`, start the server with
`DRILLME_DEV_ORIGIN=http://localhost:5173` so it takes the development
page's requests. The course format is described in
[../docs/course-format.md](../docs/course-format.md).
