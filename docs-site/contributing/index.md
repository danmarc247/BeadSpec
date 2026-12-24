# Contributing to BeadSpec+

Please read [CODE_OF_CONDUCT.md](https://github.com/danmarc247/BeadSpecPlus/blob/main/CODE_OF_CONDUCT.md) first.

## Quick links

- [Architecture](./architecture.md): how BeadSpec+ is structured
- [OpenSpec workflow](./openspec-workflow.md): when a change needs a spec
- [Design system](./design-system.md): spacing, sizes and shared parts of the interface
- [Testing](./testing.md): how to run the tests
- [Release process](./release-process.md): how a version is released

## Getting the repo running

### Prerequisites

| Tool | Install |
|---|---|
| Rust stable | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh` |
| Bun | `curl -fsSL https://bun.sh/install \| bash` |
| Node.js 26 | [nodejs.org](https://nodejs.org/). Runs the tests and scripts |
| bd CLI | `brew install beads` (macOS) or [download](https://github.com/gastownhall/beads/releases) |
| Platform toolchain | See below |

**macOS**: `xcode-select --install`

**Windows**: Visual Studio 2022 Build Tools with C++ workload

**Ubuntu/Debian**:
```bash
sudo apt-get install libwebkit2gtk-4.1-dev libssl-dev libayatana-appindicator3-dev \
  librsvg2-dev libgtk-3-dev patchelf build-essential
```

### Clone and run

```bash
git clone https://github.com/danmarc247/BeadSpecPlus.git
cd BeadSpecPlus
bun install
bun run tauri dev
```

## Contribution workflow

1. Fork and create a branch from `main` (maintainers commit to `main` directly)
2. For behavior changes, check `openspec/specs/<feature>/spec.md` before coding. See [OpenSpec Workflow](./openspec-workflow.md)
3. Make your change with small, atomic commits
4. Run the full test suite (see [Testing](./testing.md))
5. Update `docs-site/` for any user-facing changes
6. Open a PR against `main`

## License

By contributing to BeadSpec+, you agree your contributions are dual-licensed under MIT and Apache-2.0, matching BeadSpec+'s own license.
