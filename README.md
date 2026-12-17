# drillme

> Drill down into a codebase, and let it drill you until you understand it.

**Status: 0.x, early releases.** See the [changelog](CHANGELOG.md).

`drillme` turns a project (one repository, or a workspace of several) into an
interactive web course that teaches a developer to work in it. You run a
command in Claude Code; it reads the code and writes the course into the
project's `drillme/` folder. You open the course in your browser, on your
machine.

What a course gives the reader:

- **The whole first, then each part.** Each track opens with the picture:
  the parts of the system and how they relate, before any code. Then it
  takes one part at a time: what it is for, how it works, the real code,
  the edge cases. Each lesson opens with "where this sits": the same
  picture, with its part marked.
- **The real code, live.** Code tours read the project's files when the
  page opens, so they show the code as it is now.
- **Ask about any paragraph.** Your own coding agent answers from the code,
  in read-only mode, and cites the files it read. You choose its model.
- **Notes beside the code.** A code tour can split: the code on the left,
  notes on the right. Point at a block of code to light it up, click it to
  read what it does. Select any other lines to ask about them.
- **Activities, not only reading.** Diagrams of the project's map, flows
  that animate step by step, sequence, state and activity diagrams that
  play scenario by scenario (and that you can drive yourself), each
  expandable to fill the window,
  predict-then-check questions, "find it in the code" tasks, and custom
  widgets when nothing else can show an idea.
- **A dialogue with no score.** You talk an outcome through with the agent,
  like a mentor beside you: ask what is not clear, say it in your own
  words, go deeper where you want. It opens in a tab of its own, the
  lesson at hand.

## Who it is for

drillme works in two modes. You choose one when you build the course.

| Mode | You are | What happens |
|---|---|---|
| **team** | a maintainer, making a course for newcomers to your project | You review each step in the session: the map, the plan, each lesson. The course goes into your repository, and newcomers run it from there. |
| **solo** | a learner, making a course for yourself (for example, to learn an open source project) | A verifier subagent checks every claim against the code instead of you. Claims the code cannot prove are marked *inferred*, with their evidence. |

## What you need

- Linux or WSL2. The link to the agent does not run on macOS or Windows yet.
- Node 22 or later, and tmux 3.2a or later.
- [Claude Code](https://claude.com/claude-code), installed and logged in.
  It builds the course, and it answers the reader's questions.
- git, to show which commit the code is read at.

drillme installs none of these. `npx drillme doctor` checks each one and says
what to do.

## Build a course

In Claude Code, from the project's root folder:

```
/plugin marketplace add duongtdn/drillme
/plugin install drillme@drillme
/drillme:init
```

`/drillme:init` first asks one thing: do you maintain this project
(**team**), or are you learning it (**solo**)? You can also give it
directly: `/drillme:init solo`. In solo mode it then asks why you learn the
project, what you already know, and what you want to do first. You can skip
each question.

Then it builds the course in five stages:

```
1. Map         subagents survey the code; the map lists its parts and how they relate
2. Outcomes    what the reader will be able to do, grouped into tracks
3. Evidence    how a reader shows they can do it
4. Activities  which lesson forms teach each outcome
5. Lessons     written one outcome at a time; the page starts with the first one
```

- **Team mode:** each stage stops for your review. You approve it, or say
  what to change.
- **Solo mode:** the verifier checks the map and each lesson against the
  code, and the run goes on.
- **It can stop at any time.** Run `/drillme:init` again and it resumes
  where it stopped. If you edited the course's files by hand in between, it
  asks whether to keep your edits.

When it ends, it says what it wrote and what still waits, and gives the
course's URL.

## Read the course

From Claude Code: `/drillme:serve`. From a terminal, in the project's
folder:

```sh
npx drillme serve
```

Open the link it prints. The link holds a key, so only you can open the
page. The server listens on 127.0.0.1 only. It runs until you stop it:
`/drillme:stop` (or `npx drillme stop`), from any session or terminal.
Running `/drillme:serve` again restarts it.

On the page:

- **Choose a track** on the welcome page, then read lesson by lesson. The
  sidebar shows where you are, and the course remembers what you read.
- **Ask:** the button in the margin of each paragraph. Questions the course
  already answered show first; then your agent answers. In a code tour,
  select lines of code to ask about them.
- **Model:** in the header, the model for new questions and dialogues: your
  agent's default, or one of its models. A conversation keeps the model it
  started on. To offer other models, see [runtime/README.md](runtime/README.md#the-model).
- **Talk an outcome through:** a lesson can end with a dialogue, on a page
  of its own.
- **What I asked:** a drawer that shows what your questions could add to
  the course (a QnA, a common mix-up, a gap in a lesson), rewritten about
  the topic and never about you. You choose what is kept.
- **Feedback:** at the end of each lesson, "Feedback on this lesson"; on
  the welcome page, "Feedback on the track". Say what did not work for you.
  The page writes it as a note in `drillme/inbox/` and shows the command
  that folds it in.
- **When the code moves:** a lesson whose code changed since the course was
  built says so. A lesson that was rewritten since you read it shows what
  changed.

The first time the agent works in a project folder, it asks in a terminal
whether to trust that folder, and the web page cannot answer it. Run
`claude` once in the project's folder and choose "Yes, I trust this
folder". Without an agent, the lessons still read; only Ask and the
dialogue are off.

## Keep the course alive

A course is not written once. Four commands keep it right:

| Command | Use it when | What it does |
|---|---|---|
| `/drillme:update` | the code moved, or readers sent feedback | Finds what changed since the course was built, and what it reaches in the map, the plan and the lessons. Fixes only that. Folds in the notes in `drillme/inbox/`, and reworks what readers found hard. |
| `/drillme:update "<lesson or track>: <feedback>"` | you have feedback to give right now | The same, with your feedback as one more note. For example: `/drillme:update "lesson.event-path: start from the big picture, not the request"`. |
| `/drillme:plan "<goal>"` | the course should teach something new | Adds a track for that goal, with its outcomes and lessons. With no goal, it lets you add, drop, reorder or reshape outcomes. |
| `/drillme:harvest` | you asked questions on the page | The terminal form of "What I asked": goes through your conversations, and writes the parts you choose into the course. |

Every change goes through the same review as the first build: you in team
mode, the verifier in solo mode. Each command reviews only what changed.

A typical life of a course:

```
/drillme:init ──► read on the page ──► Ask, Feedback, What I asked
                        ▲                         │
                        │                         ▼
                        └──── /drillme:update ◄── notes in drillme/inbox/
                              /drillme:plan       code moved since the build
                              /drillme:harvest    a new goal
```

A course built by an older version of drillme does not open its tracks with
the picture. `course check` says so, and `/drillme:update` adds it.

## What goes into your repository

drillme writes files and never touches git. It makes no branch, no commit
and no pull request. When a command ends, it suggests a commit message;
how the course reaches your repository is your call.

```
drillme/
  state.json      the mode, the commit each repository was read at, how far each stage is
  map/            the project's parts and how they relate
  plan/           tracks, outcomes, evidence and activities
  lessons/        one Markdown file per lesson
  qna/            questions the course answers
  widgets/        custom widgets, if any
  inbox/          readers' notes and feedback, waiting for the next update
  .work/          working files while building (ignored by git)
  .learner/       your progress and your questions (ignored by git)
```

- **Commit** everything but `.work/` and `.learner/`. `/drillme:init`
  makes git ignore those two: in `.gitignore` in team mode, and in
  `.git/info/exclude` in solo mode, so a course you build for yourself
  leaves the project's files alone.
- **Your own data stays on your machine.** Your progress and your
  conversations are kept in `drillme/.learner/`. They reach the course only
  when you choose, through "What I asked" or `/drillme:harvest`.
- **Everything is plain Markdown,** so a person can read and edit it. The
  format is described in [docs/course-format.md](docs/course-format.md).

In team mode, once the course is in the repository, newcomers need no
plugin: they run `npx drillme serve` in the project.

## Commands at a glance

In Claude Code (the plugin):

| Command | Does |
|---|---|
| `/drillme:init [team\|solo]` | Builds the course, or resumes building it. |
| `/drillme:serve [--port <n>]` | Starts the course's page and gives its URL; restarts it if it runs. |
| `/drillme:stop` | Stops the course's page, wherever it was started. |
| `/drillme:update ["<target>: <feedback>"]` | Brings the course up to date with the code and readers' feedback. |
| `/drillme:plan ["<goal>"]` | Adds a track for a new goal, or changes the plan. |
| `/drillme:harvest` | Writes what your questions gave into the course. |

In a terminal (the npm package):

| Command | Does |
|---|---|
| `npx drillme serve [--dir <project>] [--port <n>] [--agent <id>]` | Starts the page. Default port 4320. |
| `npx drillme doctor [--dir <project>]` | Checks what drillme needs, and the course's files. |
| `npx drillme stop [--dir <project>]` | Stops the course's server. |

## How it is built

| Part | For | Where |
|---|---|---|
| The Claude Code plugin `drillme` | building and changing the course | this repository's root: `skills/`, `agents/` |
| The npm package `drillme` | reading the course: the local server and the web page | [`runtime/`](runtime/) |

The runtime drives your coding agent through
[`@duongtdn/agent-cockpit`](https://www.npmjs.com/package/@duongtdn/agent-cockpit).
To work on drillme itself, see [runtime/README.md](runtime/README.md).

### Releases

The plugin and the npm package are released together, under one version.
The marketplace pins the plugin to the release's tag, so an install gets
the skills of that release, never unreleased work on `main`. A release is
one commit on `main` that sets the version `X.Y.Z` in:

- `runtime/package.json` and `runtime/plugin/.claude-plugin/plugin.json`;
- `.claude-plugin/plugin.json`;
- `.claude-plugin/marketplace.json`: the plugin's `ref`, `vX.Y.Z`;
- `CHANGELOG.md`: a section `[X.Y.Z] - <date>`;

then the tag `vX.Y.Z` on that commit. The release workflow checks each of
these, then publishes the npm package with provenance.

## License

[MIT](LICENSE)
