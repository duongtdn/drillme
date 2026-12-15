# Changelog

All notable changes to the `drillme` plugin and the `drillme` npm package.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow semver and stay `0.x` until 1.0.

## [Unreleased]

### Added

- The runtime's first version (`runtime/`, the npm package `drillme`):
  `drillme serve` and `drillme doctor`. It reads a course folder (format 1,
  [docs/course-format.md](docs/course-format.md)) and serves its web on
  127.0.0.1: the first open with one card per track, the lesson page with
  its lessons in groups and their states, prose, diagrams drawn from the
  map, code tours that read the code live, the lesson's QnA, search, light
  and dark themes. Any paragraph can be asked about: the learner's own
  coding agent answers from the code, read-only, through
  `@duongtdn/agent-cockpit` (Claude Code today).
- CI, and a release workflow that publishes the npm package from a tag.

- Repository created.
