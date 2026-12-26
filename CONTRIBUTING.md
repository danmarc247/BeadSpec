# Contributing to BeadSpec+

BeadSpec+ is a desktop app for the [Beads](https://github.com/gastownhall/beads) issue tracker. This guide covers the development setup, the architecture and pull requests.

Contributions are dual-licensed under MIT and Apache-2.0, matching BeadSpec+'s own license. By submitting a PR you agree that your contribution is released under both licenses.

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [Development Setup](#development-setup)
- [Architecture Overview](#architecture-overview)
- [Project Workflow (OpenSpec + Beads)](#project-workflow)
- [Making Changes](#making-changes)
- [Testing](#testing)
- [Pull Request Guidelines](#pull-request-guidelines)
- [Code Style](#code-style)
- [Getting Help](#getting-help)

---

## Prerequisites

Install these tools first:

| Tool | Why | Install |
|---|---|---|
| [Rust stable](https://rustup.rs/) | Tauri backend | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh` |
| [Bun](https://bun.sh/) | JS package manager + scripts | `curl -fsSL https://bun.sh/install \| bash` |
| [Node.js](https://nodejs.org/) 26 | Runs the tests and scripts | Download from nodejs.org |
| [bd](https://github.com/gastownhall/beads) | Beads CLI, required at runtime | `brew install beads` (macOS) or download from releases |

**Platform-specific toolchain:**

- **macOS**: `xcode-select --install`
- **Windows**: Visual Studio 2022 Build Tools with the "Desktop development with C++" workload
- **Ubuntu/Debian**:
  ```bash
  sudo apt-get install libwebkit2gtk-4.1-dev libssl-dev libayatana-appindicator3-dev \
    librsvg2-dev libgtk-3-dev patchelf build-essential
  ```

---

## Development Setup

```bash
# 1. Clone
git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus

# 2. Install JS deps
bun install

# 3. Launch in development mode (hot-reload for both Vite and Rust)
bun run tauri dev
```

Other useful commands:

```bash
bun run dev           # Vite dev server only (no Tauri shell)
bun run typecheck     # TypeScript type check
bun run lint          # ESLint
bun run gen-bindings  # Regenerate src/bindings.ts from Rust (run after any Tauri command change)
cargo test            # Rust unit tests (from src-tauri/)
bun run test:unit     # Frontend tests (Vitest)
bun run build         # Production frontend build
bun run tauri build   # Full production installer
```

---

## Architecture Overview

BeadSpec+ reads and writes issues through Beads:

- **Supported projects** use the HTTP API of a local `bd serve` that BeadSpec+ starts.
- **Embedded projects**, and operations that need hooks or other policies, use `bd` commands.

See [Architecture](docs-site/contributing/architecture.md) for details.

Key layers:

| Layer | Technology | Location |
|---|---|---|
| App shell | Tauri 2.0 | `src-tauri/` |
| Rust backend | `reqwest`, `specta`, `tauri-specta`, `tokio` | `src-tauri/src/` |
| IPC bindings | Auto-generated via `specta` / `tauri-specta` | `src/bindings.ts` (generated) |
| Frontend | React 19, TypeScript, Vite | `src/` |
| Server state | TanStack Query | `src/hooks/` |
| UI state | Zustand | `src/stores/` |
| Styling | Tailwind CSS 4 | `src/` |
| Markdown | `react-markdown` | `src/components/markdown/` |
| Graphs | React Flow | `src/components/` |
| Keyboard shortcuts | Table in `src/lib/shortcuts.ts`, used through `useShortcut` | `src/hooks/useShortcut.ts` |

**IPC rule**: never call raw `invoke()` strings. Always use the typed wrappers from `src/bindings.ts`. After changing any Tauri command signature, run `bun run gen-bindings`.

**Import rule**: `src/lib`, `src/stores`, `src/hooks`, `src/contexts` and `src/utils` do not import from `src/components`. Move what both need into one of these folders. `src/test/layers.test.ts` checks this.

**Reload rule**: a query with data of one project starts with its name and the project path. `src/hooks/projectInvalidation.ts` lists the names to reload after an issue changed, `src/hooks/useSpecReview.ts` those to reload after a spec file changed. `src/test/queryFamilies.test.ts` fails for a new name until you add it to one of these lists or give the reason why it needs no reload.

**Multi-project**: each project path has its own Beads connection. There is no global one.

---

## Project Workflow

BeadSpec+ uses **OpenSpec** for agreed behavior and **Beads** (`bd`) for task tracking.

- `openspec/specs/`: the specs of the current behavior, one directory per feature area.
- `openspec/changes/`: open change proposals (spec changes, tasks and design decisions).
- `.beads/`: the Beads issue database. It is version-controlled, so do not delete it.

If you are making a change that affects a Tauri command signature, public API shape, user-visible behavior, or data model, create an OpenSpec change proposal first. For small bug fixes and typo/doc changes this is not required.

External contributors can skip Beads. Describe the change in your PR, and the maintainer links it to the relevant issues.

---

## Making Changes

Maintainers work on `main` directly, in small commits, and run `bun run check` before each push. The steps below are for contributions from a fork.

1. Fork the repository and create a feature branch from `main`.
2. For behavior changes, check `openspec/specs/<feature>/spec.md` to understand the intended behavior before writing code.
3. Implement your change. Keep commits small and atomic.
4. Run the test suite before opening a PR (see [Testing](#testing)).
5. Update or add documentation in `docs-site/` for any user-facing behavior changes.
6. Open a PR against `main`.

---

## Testing

```bash
# TypeScript type safety
bun run typecheck

# Linting (no errors, no warnings)
bun run lint

# Rust unit tests
cd src-tauri && cargo test

# Frontend unit tests
bun run test:unit

# Full build smoke test
bun run build
```

Integration tests that run `bd` commands should use a real `bd` environment if possible.

---

## Pull Request Guidelines

- **Title**: short, imperative sentence (e.g. "Add keyboard shortcut for quick capture"). Under 72 characters.
- **Description**: explain what changed and why.
- **Scope**: keep PRs focused. One feature / bug fix per PR.
- **Checklist** (in the PR template):
  - [ ] Tests added or explained why not needed
  - [ ] `bun run typecheck` passes
  - [ ] `bun run lint` passes
  - [ ] Documentation updated (if user-facing change)
  - [ ] If IPC command changed: `bun run gen-bindings` run, `src/bindings.ts` committed

---

## Refresh the Web View screenshots

Use a Linux host with Beads, Chromium for Playwright and a built headless server. The smoke test uses a temporary Harbor project and a 390 × 844 viewport. Run it from the repository root after changing issue navigation or the creation form.

```bash
bun run build:no-bindings
shots=$(mktemp -d)
BEADSPEC_LIST_SCREENSHOT="$shots/work.png" \
BEADSPEC_DETAIL_SCREENSHOT="$shots/detail.png" \
BEADSPEC_PHONE_SCREENSHOT="$shots/create.png" \
node scripts/test-data/web-editor.ts /path/to/beadspec-server
```

Inspect the three OLED images before converting them to WebP at quality 91. Save them under `docs-site/public/screenshots/mobile-{work,detail,create}.webp`. Use these server captures after generating the demo screenshots. Check the README, the Web View guide and the homepage. Run `bun run docs:check-links` from the root and `bun run docs:build` in `docs-site`.

## Code Style

- **TypeScript**: ESLint config at `eslint.config.js` enforces style. `bun run lint` must pass without errors or warnings.
- **Rust**: `cargo fmt` and `cargo clippy` (warnings are treated as errors in CI).
- **Comments**: add a comment only when the reason for the code is not obvious, such as a hidden constraint or a workaround for a specific bug.
- **Abstractions**: do not add one for a few similar lines.

---

## Getting Help

- **Bugs, feature requests and questions**: this fork has no public issue list at the moment. Pull requests are welcome.
- **Security issues**: this fork does not take security reports at the moment. See [SECURITY.md](SECURITY.md).
