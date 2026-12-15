# drillme

> Drill down into a codebase, and let it drill you until you understand it.

**Status: in development, nothing released yet.**

`drillme` turns a project (one repository, or a workspace of several) into an
interactive web course that teaches a developer to work in it. The course
lives in the project's `drillme/` folder and runs on your machine. Its AI is
your own coding agent, reading the real code: lessons show live code, any
paragraph can be questioned inline, and a dialogue with no score helps you
explain the ideas in your own words.

Two modes:

- **team**: a maintainer builds the course for newcomers and reviews each
  step in the session; questions learners choose to share are written into
  the course, for the team to commit as it works.
- **solo**: you build a course for yourself, for example to learn an open
  source project; the course marks what it inferred, with its evidence.

## Two parts

| Part | For | Where |
|---|---|---|
| The Claude Code plugin `drillme` | whoever makes the course: `/drillme:init`, `/drillme:plan`, `/drillme:update`, `/drillme:harvest`, `/drillme:serve` | this repository's root |
| The npm package `drillme` | whoever learns from it: `npx drillme serve` | [`runtime/`](runtime/) |

The runtime drives the coding agent through
[`@duongtdn/agent-cockpit`](https://www.npmjs.com/package/@duongtdn/agent-cockpit).
It needs Node 22 or later, tmux 3.2a or later and a coding agent (Claude Code
today).

drillme writes files and never touches git: it makes no branch, commit or
pull request. How the course reaches your repository is your call.

## Making a course

In Claude Code, from the project's root:

```
/plugin marketplace add duongtdn/drillme
/plugin install drillme@drillme
/drillme:init
```

`/drillme:init` asks whether you maintain the project or are learning it,
surveys the code with parallel subagents, writes the project map, plans
outcomes, evidence and activities, then writes the lessons one outcome at
a time and starts the course's page when the first is ready. In team mode
it stops for your review at each layer; in solo mode a verifier checks
the claims against the code instead. Run it again to resume where it
stopped. `/drillme:serve` starts the page later.

## License

[MIT](LICENSE)
