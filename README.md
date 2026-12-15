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
  step; questions learners choose to share come back as pull requests.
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

## License

[MIT](LICENSE)
