# Testing

## Running the test suite

```bash
# TypeScript type check
bun run typecheck

# ESLint (must pass with zero warnings)
bun run lint

# Rust unit tests
cd src-tauri && cargo test

# Rust linting
cd src-tauri && cargo clippy -- -D warnings

# Rust formatting check
cd src-tauri && cargo fmt -- --check

# Frontend unit tests (Vitest)
bun run test:unit

# UI tests in a browser (Playwright, see below)
bun run test:ui

# Full frontend build smoke test
bun run build
```

## CI gates

Every PR must pass the CI workflow (`.github/workflows/ci.yml`) which runs:
- TypeScript typecheck
- ESLint
- Frontend build
- UI tests (Ubuntu only)
- Cargo fmt check
- Cargo clippy
- Cargo test

across macOS, Windows, and Ubuntu.

## Writing tests

### Rust

Place unit tests in the same file as the code under test (in a `#[cfg(test)] mod tests { }` block) or in `src-tauri/tests/` for integration tests.

Use `tempfile` (already a dev dependency) for filesystem fixtures.

### Frontend

Tests use [Vitest](https://vitest.dev/) and live in `src/**/__tests__/` or alongside their component as `*.test.ts` / `*.test.tsx`.

Use real Tauri IPC where possible rather than mocking `invoke()`. For pure React component tests, mocking the data layer is fine.

## Browser demo

`bun run demo` runs the app in a normal browser with a fake backend and an invented project. You don't need Rust, Beads or Tauri. Open <http://127.0.0.1:5199/>.

Use it to work on the interface, to see states that are hard to reach, or to try a very large project. Changes you make are kept in memory until you reload the page. It does not test the Rust backend, and Chromium is not the web view that the desktop app uses.

Add options to the URL, for example `/demo.html?theme=light&scenario=error`:

| Option | Values (first is the default) |
|---|---|
| `scenario` | `default`, `no-project`, `first-run`, `empty`, `unlabelled` (issues without branch and repo labels), `loading`, `connecting`, `error`, `connect-error`, `recovery`, `bd-missing` |
| `theme` | `dark`, `light`, `system` |
| `density` | `default`, `compact`, `comfortable` |
| `issues` | Number of extra generated issues, such as `5000` |
| `changes` | Number of extra generated OpenSpec changes, such as `300` |
| `requirements` | Adds an OpenSpec change with this many requirements, such as `500` |
| `delay` | Milliseconds added to every backend command |
| `gitnexus` | `fresh`, `stale`, `off` (not installed), `unindexed`, `broken` (index needs a rebuild) |
| `git` | `on`, `none` (the project is not in a git repository) |
| `gh` | `on`, `missing`, `signed-out`, `offline`, `not-github` (the remote is somewhere else) |
| `commits` | Number of extra generated commits that name `harbor-9k2.2`, such as `60` |
| `openspec` | `on`, `off` (OpenSpec CLI not installed) |
| `gascity` | `running`, `starting`, `off` (installed, supervisor stopped), `none` (no city yet), `not-installed` |
| `ruflo` | `on`, `off` |
| `actor` | Name used by the Focus view (`me`) |
| `shortcut` | `free`, `taken` (quick-capture shortcut) |
| `window` | `main`, `quick-capture` |

The code is in `src/demo/`:

| File | Content |
|---|---|
| `handlers.ts` | One handler per backend command |
| `data.ts` | The invented project. Never put real names, paths or issues here |
| `openspec/` | The specs and changes of the invented project, as ordinary OpenSpec files |
| `specs.ts` | Specs, changes and reviews in memory |
| `project.ts` | Issue data in memory, and the filter rules of `list_tasks` |
| `gascity.ts`, `gitnexus.ts`, `traceability.ts` | The invented Gas City, code index, and commits with their pull requests |
| `plugins.ts` | Tauri plugin calls (settings store, window, opener) |
| `options.ts` | The URL options |

### Add a command

After you add a Rust command and regenerate `src/bindings.ts`, `bun run typecheck` fails until the demo has a handler for it. Add one to `handlers.ts` with the same name as in `bindings.ts`. Its parameters and result are typed for you:

```ts
getTideTable: (_path, port) => ({ port, tides: [] }),
```

Use `() => null` if the command returns nothing, and `fail('message')` to return an error.

The demo is never part of a release: `vite.config.ts` does not include `demo.html`, and `src/demo/productionBuild.test.ts` checks the production build.

## UI tests

`bun run test:ui` starts the demo on its own port and tests it with [Playwright](https://playwright.dev/). Install the browser once:

```bash
bunx playwright install --only-shell chromium
```

Tests live in `tests/ui/*.ui.ts`. Import `test` and `expect` from `./demo` and open the app with `openDemo`:

```ts
test('searches issues', async ({ page, openDemo }) => {
  await openDemo({ issues: 5000 })
  await page.getByPlaceholder('Search…').fill('part 4996')
  await expect(issueRow(page, 'part 4996')).toBeVisible()
})
```

A test also fails if the page logs an error, calls a command without a handler, or requests anything outside the local server. Find elements by role and name, as a user would, not by CSS class.

To test two worktrees at the same time, give one another port: `DEMO_PORT=5300 bun run test:ui`. If a test fails, Playwright prints the command that opens its trace.

## Screenshots for the docs

`bun run screenshots` takes pictures of the demo in both themes and writes them to `build/screenshots/` as WebP, at most 1600 pixels wide. It does not change the images in the docs: check the results and copy the ones you need to `docs-site/public/screenshots/`.

| Variable | Effect |
|---|---|
| `SCREENSHOT_DIR` | Another output folder |
| `SCREENSHOT_FORMAT=png` | PNG instead of WebP |
| `SCREENSHOT_WIDTH` | Another maximum width; `0` keeps the full size |

To take only some, add a filter: `bun run screenshots -g "task-list|settings"`. The list of screenshots is in `tests/ui/docs.screenshots.ts`.

## Windows screenshots

`bun run visual:windows` photographs BeadSpec on Windows, in both themes and at two window sizes. Run it on Windows, or in WSL on a Windows machine. It uses the debugging port of the app's web view: it never moves the mouse, types, or captures the screen, and the window stays hidden.

```bash
# The real app. Get beadspec.exe from the workflow "Windows visual test build".
bun run visual:windows -- --exe path/to/beadspec.exe

# The browser demo in Edge, with full data in every view
bun run visual:windows -- --demo --scale 1,1.25,1.5
```

The images and an `index.md` with problems and console errors go to `build/visual-windows/<time>/`. `--help` lists all options, for example a project to open.

- The test build has its own identifier (`src-tauri/tauri.visual-test.conf.json`), so it never touches the data of an installed BeadSpec. It adds no tray icon and no global shortcut.
- Everything on the Windows side is in `%LOCALAPPDATA%\BeadSpecVisualTest`. You can delete that folder. From WSL, the first run downloads Node.js for Windows into it.
- To photograph a new view of the app, add one entry to `scripts/visual-windows/views.mjs`. The demo run uses the list in `tests/ui/docs.screenshots.ts`.

## What to test

- Pure logic functions in `src/lib/` and `src/utils/` — these are the highest-value tests
- Rust functions with non-trivial logic in `src-tauri/src/`
- Critical UI behaviors (filter logic, keyboard navigation) via component tests

You do not need to mock the Dolt database for unit tests. Integration tests that exercise `bd` commands or SQL queries should use a real `bd` environment when possible.

## CI-only checks

The following are enforced in CI but are good to run locally too:
- `cargo fmt -- --check` — Rust formatting
- `cargo clippy -- -D warnings` — no Rust warnings
