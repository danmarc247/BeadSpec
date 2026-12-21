# Changelog

All notable changes to BeadSpec are documented here. Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Releases use [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-21

See the [README](README.md#whats-new-in-020) for a full explanation. Items marked *(upstream)* come from boardthatpowder/BeadSpec work completed after 0.1.4.

### Added
- SSH projects: open a remote Beads checkout with an `ssh://` address, browse and validate its OpenSpec changes, and import tasks into the remote ledger
- Gas City: open Beads-backed rigs, including HTTP attachments, and discover a remote city's rigs
- On-demand Apple Silicon macOS test build
- Activity feed, epic dashboard, memory browser, process browser, session snapshots, captured reviews and worker findings *(upstream)*
- OpenSpec documents in workspace tabs, validation history, paused-issue indicators and branch/worktree mismatch warnings *(upstream)*
- Light theme and a System/Light/Dark setting *(upstream)*
- Opt-in live updates through the Beads journal, and connection status in Health *(upstream)*

### Changed
- **Breaking:** Beads 1.3 or newer is required; Gas City rigs and HTTP attachments need 1.4.1 *(1.3 requirement: upstream)*
- Issue data uses the Beads HTTP API and native `bd` commands instead of SQL queries *(upstream)*
- OpenSpec validation and task import use the `openspec` and `bd` CLIs instead of Ruflo
- Task import can be run again after an interruption without creating duplicates
- Unified status colors, redesigned issue rows and progress bar, and accessibility and motion improvements *(upstream)*
- macOS releases are Apple Silicon only
- Git worktrees use Beads' built-in workspace discovery instead of symlinks

### Fixed
- OpenSpec tasks with three-part numbers such as `1.2.3` are recognized
- Closing a blocked issue names the issues that block it when `bd` handles the close
- Journal startup coverage and the scope of task relationship reads *(upstream)*
- Strict Clippy errors on current Rust

## [0.1.3] - 2026-05-13

### Fixed
- OpenSpec Changes card now counts Beads progress server-side, so deferred, blocked, and closed issues are no longer silently dropped by the global UI status filter. The `imported → ID` pill also survives the status filter.

## [0.1.0] - 2026-05-11

### Added
- Task list with grouping, filtering, and virtualized rendering
- Dependency graph (React Flow + Cytoscape.js)
- Smart views — saved filtered queries
- Velocity / burndown charts (Recharts)
- OpenSpec change browser — view in-flight specs from inside the app
- Quick capture window — global shortcut for fast issue creation
- System tray with popover
- Dolt server self-recovery dialog
- Real-time sync via `dolt_log()` polling
- Markdown description editor (TipTap)
- Keyboard shortcuts throughout (platform-aware Cmd/Ctrl)
- Settings — `bd` binary path override, density, theme
- Multi-project support — one Dolt pool per project path
- Cross-platform installers — macOS (universal), Windows, Linux

[Unreleased]: https://github.com/danmarc247/BeadSpec/commits/main
[0.2.0]: https://github.com/danmarc247/BeadSpec/blob/main/README.md#whats-new-in-020
[0.1.3]: https://github.com/boardthatpowder/BeadSpec/compare/v0.1.0...v0.1.3
[0.1.0]: https://github.com/boardthatpowder/BeadSpec/releases/tag/v0.1.0
