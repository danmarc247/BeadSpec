# Testing

## Running the test suite

```bash
# TypeScript type check
bun run typecheck

# ESLint (no errors, no warnings)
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

# Rust integration tests against real bd, dolt, and openspec projects
bun run test:integration

# Real bd against mock issue trackers
bun run test:trackers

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

The jobs run on Ubuntu and Windows. The Cargo jobs also run on macOS every week and on request.

The integration workflow (`.github/workflows/integration.yml`) also installs pinned releases of `bd`, `dolt`, and `openspec` and runs `bun run test:integration` and `bun run test:trackers` on Linux and Windows (plus `bun run screenshots` on Windows). Windows is slower, so three computers share its tests. To run one of these parts, set `INTEGRATION_PART` to `changes-embedded`, `changes-server` or `rest`.

## Writing tests

### Rust

Place unit tests in the same file as the code under test (in a `#[cfg(test)] mod tests { }` block) or in `src-tauri/tests/` for integration tests.

Use `tempfile` (already a dev dependency) for filesystem fixtures.

The tests of the coding agent setup (`cargo test --lib agents::`) use a temporary home folder and stand-ins that only print a version. They never start a real agent. `src/demo/agents.json` is what the Rust code returns in one of them; `UPDATE_DEMO=1` writes it again.

The tests in `src-tauri/tests/mcp/` start the real `beadspec-mcp` program and talk to it over stdin and stdout. `cargo test --test mcp` runs those that need no other tools; `bun run test:integration` also runs those in `real.rs`.

### Outside products

`src-tauri/src/contracts.rs` lists every product that BeadSpec+ talks to or looks for: Beads, OpenSpec, Gas City, GitNexus, git, GitHub CLI, Ruflo, Dolt, the coding agents, the agent environments, the issue trackers, the MCP server, SSH, WSL and the package registries. For each one it names the tests for a missing, old or broken copy, real answers, the switch that turns it off, failures, timeouts, installing, updating and removing, the interface, Windows and WSL. A question can have a reason in place of a test.

`cargo test --lib contracts::` fails when a product has no entry, when a named test is gone, or when the code starts a program without an entry. So a new integration starts with an entry there.

Commands of the app belong to a part in `src/test/commandParts.ts`. `tests/ui/off.ui.ts` switches the parts off, opens every tab, and fails when a command of such a part is called.

Two tests use an installed program and a temporary home folder:

```bash
cd src-tauri
BEADSPEC_TEST_GC=/path/to/gc cargo test --lib real_gc -- --ignored
BEADSPEC_TEST_GITNEXUS=/path/to/gitnexus cargo test --lib real_gitnexus -- --ignored
```

### Frontend

Tests use [Vitest](https://vitest.dev/) and live in `src/**/__tests__/` or alongside their component as `*.test.ts` / `*.test.tsx`.

Use real Tauri IPC where possible rather than mocking `invoke()`. For pure React component tests, mocking the data layer is fine.

### Issue trackers

`bun run mock:trackers` starts local stand-ins for Linear, Jira, GitHub Issues and GitLab Issues with a connected test project. See [Mock issue trackers](https://github.com/danmarc247/BeadSpecPlus/blob/main/docs/developers/tracker-mocks.md).

## Browser demo

`bun run demo` runs the app in a normal browser with a fake backend and an invented project. You don't need Rust, Beads or Tauri. Open <http://127.0.0.1:5199/>.

Use it to work on the interface, to see states that are hard to reach, or to try a very large project. Changes you make are kept in memory until you reload the page. It does not test the Rust backend, and Chromium is not the web view that the desktop app uses.

Add options to the URL, for example `/demo.html?theme=light&scenario=error`:

| Option | Values (first is the default) |
|---|---|
| `scenario` | `default`, `no-project`, `first-run` (opens the setup), `empty`, `unlabelled` (issues without branch and repo labels), `loading`, `connecting`, `error`, `connect-error`, `bd-missing`, `shared-server` (joined with `bd connect`), `shared-server-refused` (without a valid token), `all-closed` (every issue is finished) |
| `update` | How BeadSpec+ itself is updated: `in-app`, `page`, `command`, `wrong-signature` |
| `has` | What the project has: `everything`, `no-openspec`, `nothing` (a folder with Git only). Together with `tools`, `openspec`, `gitnexus`, `gascity`, `ruflo` and `tracker=unfinished` it shows each setup page, for example `has=nothing&tools=missing` for Beads |
| `theme` | `oled`, `dark`, `light`, `cream`, `system` |
| `density` | `default`, `compact`, `comfortable` |
| `advanced` | `on`, `off` (start with Advanced mode off to inspect the focused default sidebar and Settings) |
| `issues` | Number of extra generated issues, such as `5000` |
| `runs` | Number of workflow runs with eight steps each, such as `2`. The first one is under way |
| `changes` | Number of extra generated OpenSpec changes, such as `300` |
| `requirements` | Adds an OpenSpec change with this many requirements, such as `500` |
| `delay` | Milliseconds added to every backend command |
| `gitnexus` | `fresh`, `stale`, `off` (not installed), `unindexed`, `broken` (index needs a rebuild), `outdated` (GitNexus too old), `too-large` (indexing runs out of memory) |
| `git` | `on`, `none` (the project is not in a git repository) |
| `gh` | `on`, `missing`, `signed-out`, `offline`, `not-github` (the remote is somewhere else) |
| `commits` | Number of extra generated commits that name `harbor-9k2.2`, such as `60` |
| `openspec` | `on`, `off` (OpenSpec CLI not installed) |
| `leftovers` | `off`, `on` (finished OpenSpec changes and issues that look forgotten, for **Clean up**) |
| `packs` | Packs of the city and the registry: `some`, `none` (only the built-in ones), `broken` (a changed download), `saved` (no connection, older list), `unreachable` (no connection and no list), `no-git`, `refused` (a change does not fit the city), `taken-back` (a change fails and is undone) |
| `gascity` | `running`, `busy` (four rigs, ten agents at work), `stuck` (questions, failing agents), `small` (one rig), `starting`, `off` (installed, supervisor stopped), `none` (no city yet), `not-installed` |
| `needs` | `default`, `none`, `failing`: what waits in **Needs you** |
| `ruflo` | `on`, `off` |
| `rufloPart` | `on`, `off` (the part is switched off in the settings; `ruflo=off` means that it is not installed) |
| `doctor` | `on`, `unsupported` (a database that `bd doctor` cannot check) |
| `tools` | `preview`, `failing` (pretends to run a command that fails), `missing` (no tool is installed, except Gas City, which follows `gascity`), `working` (pretends to run commands, and only OpenSpec fails), `lost` (loses the connection after the first command), `setup` (Node.js, Beads, OpenSpec and GitNexus start missing and install in dependency order) |
| `place` | What **Add project** finds: `found`, `empty`, `plans-only` (OpenSpec without Beads), or a problem: `folder-missing`, `not-a-folder`, `no-permission`, `ssh-missing`, `host-key-unknown`, `host-key-changed`, `not-signed-in`, `host-not-found`, `host-unreachable`, `wsl-missing`, `distribution-missing`, `other` |
| `found` | `some`, `none` (no project in the usual folders) |
| `wsl` | `on`, `off` (a computer without WSL) |
| `agents` | `mixed`, `no-server` (Settings > Coding agents without BeadSpec+'s MCP server) |
| `tracker` | `off`, `none` (switched on without a tracker), `unfinished` (no address yet), `linear`, `jira`, `github`, `gitlab` |
| `trackerState` | `ready`, `no-token`, `wrong-token`, `offline`, `rate-limited` |
| `sessions` | Past sessions: `off`, `ready`, `old` (index is old), `no-index`, `not-installed` (found at the second look), `slow` (the search is not finished), `failing` |
| `findings` | Number of extra generated findings in a code scan, such as `5000` |
| `trackerIssues` | Number of extra generated issues in the tracker, such as `5000` |
| `environments` | `off`, `on` (all agent environments are switched on, so issues have **Open in**) |
| `chat` | `off`, `new` (switched on, nothing set up), `unfinished`, `running`, `failed` (Slack refused a token), `blocked` (the city was never started), `discord` (only the Discord pack): the tab **Chat** of the city |
| `finished` | `none`, `single`, `bundle` (agents finish one issue or a whole plan with the first Live refresh, after 5 seconds), `history` (the bell already has messages). Turns Live on |
| `news` | `none`, `some` (issues and plans that others changed since the last look, and a last visit 3 hours ago), `quiet` (a last visit, and nothing happened since) |
| `actor` | Name used by the Focus view (`me`) |
| `editor` | `ask` (none chosen yet), `chosen`, `remote` (the chosen one cannot open the file, so its path can be copied), `none` (none found) |
| `edits` | `alone`, `conflict` (somebody else changes the same field right before the first edit) |
| `shortcut` | `free`, `taken` (quick-capture shortcut) |
| `window` | `main`, `quick-capture`, `design` (the [design system](./design-system.md) page) |

The code is in `src/demo/`:

| File | Content |
|---|---|
| `handlers.ts` | One handler per backend command |
| `data.ts` | Demo-only data (other projects, Ruflo, activity). The shared sample project lives in `test-data/harbor/` |
| `sample.ts` | Loads issues and OpenSpec changes from `test-data/harbor/` |
| `openspec/` | Demo OpenSpec specs and delta changes for the review workspace |
| `specs.ts` | Specs, changes and reviews in memory |
| `project.ts` | Issue and OpenSpec data in memory, loaded from `test-data/harbor/` |
| `filterTasks.ts` | Filter rules of `list_tasks`, checked against Rust with `test-data/list-tasks-cases.json` |
| `finishedWork.ts` | Agents that finish work, for the notifications |
| `packs.ts` | Packs of the registry and of the invented city |
| `gascity.ts`, `cityScenes.ts`, `gitnexus.ts`, `traceability.ts` | The invented Gas City, code index, and commits with their pull requests |
| `locations.ts` | Folders, hosts and WSL distributions for adding a project |
| `chat.ts` | Slack and Discord for the invented city |
| `sessions.ts` | Invented past sessions of coding agents |
| `trackers.ts` | The issue tracker, from the same data as the mock servers |
| `plugins.ts` | Tauri plugin calls (settings store, window, opener) |
| `design/` | The page with all tokens and shared parts |
| `options.ts` | The URL options |

### Add a command

After you add a Rust command and regenerate `src/bindings.ts`, `bun run typecheck` fails until the demo has a handler for it. Add one to `handlers.ts` with the same name as in `bindings.ts`. Its parameters and result are typed for you:

```ts
getTideTable: (_path, port) => ({ port, tides: [] }),
```

Use `() => null` if the command returns nothing, and `fail('message')` to return an error.

The demo is never part of a release: `vite.config.ts` does not include `demo.html`, and `src/demo/productionBuild.test.ts` checks the production build.

The [Learn](./introductions.md) page uses the same backend for its sample project. That is a build of its own in `dist/sample/`, and it is part of a release.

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

### Accessibility check

`tests/ui/accessibility.ui.ts` checks the app with [axe](https://github.com/dequelabs/axe-core) against WCAG 2.2, levels A and AA, in the dark and in the light theme. It opens every tab of `src/lib/tabs.ts` with the texts for developers and for project managers, and every stop of the tour in `tests/ui/tour.screenshots.ts`: the views with an entry opened, the dialogs, and the pages of the setup. A new tab is checked automatically; add a stop to the tour for a new dialog.

To check one stop: `bun run test:ui accessibility -g "command-palette"`. A failure names the rule, the element and the theme. Fix the cause. If an exception cannot be avoided, write the reason next to it. axe finds only a part of all problems, so also use a new view with the keyboard alone.

## Screenshots for the README and the docs

`bun run screenshots` takes pictures of the demo in both themes and writes them to `build/screenshots/` as WebP, at most 1600 pixels wide. It does not change the images in the docs: check the results and copy the ones you need to `docs-site/public/screenshots/`.

| Variable | Effect |
|---|---|
| `SCREENSHOT_DIR` | Another output folder |
| `SCREENSHOT_FORMAT=png` | PNG instead of WebP |
| `SCREENSHOT_WIDTH` | Another maximum width; `0` keeps the full size |
| `SCREENSHOT_THEME` | One theme only: `oled`, `dark`, `light` or `cream` |

The README and the docs use the OLED black theme: run `SCREENSHOT_THEME=oled bun run screenshots`, and leave out `-oled` from the names when you copy the files.

To take only some, add a filter: `bun run screenshots -g "task-list|settings"`. The list of screenshots is in `tests/ui/docs.screenshots.ts`.

`bun run screenshots:tour` takes a larger set for reviewing the app as a whole: every view with an entry opened, and every dialog, in the OLED black theme at 1280 x 800. Set `SCREENSHOT_THEME` to `dark`, `light` or `cream` for another theme. It writes numbered PNG files to `build/tour/`, or to `SCREENSHOT_DIR`. Pictures of a feature that this version does not have are skipped with a message. The list is in `tests/ui/tour.screenshots.ts`; add an entry when you add a view or a dialog. The [accessibility check](#accessibility-check) uses the same list.

## Edges and sizes

`bunx playwright test --config playwright.measure.config.ts` opens every view at 1280 and 720 pixels. It writes the left edges of header, toolbar and content, the heights of the controls and the gaps between them to `build/alignment/`, with a picture of each view. It reports and does not fail. Use it before and after a view is moved to the tokens of the [design system](./design-system.md). `SCREENSHOT_THEME` and `MEASURE_DIR` set the theme and the folder.

## Test data and integration tests

The browser demo, docs screenshots, disposable test projects, and backend integration tests all share one fictional sample project in `test-data/harbor/` (see `test-data/harbor/README.md`). All scripts run on Node only so they work on Linux, macOS, and Windows.

### Create a disposable test project

`bun run test-data [folder] [options]` turns `test-data/harbor/` into a real Git, Beads, and OpenSpec project in an isolated home folder, leaving your own Beads, Git, and OpenSpec configuration untouched. Without a folder it creates a new temporary directory.

| Option | Effect |
|---|---|
| `--issues <n>` | Add `n` generated issues (up to 999999) |
| `--changes <n>` | Add `n` generated OpenSpec changes (up to 999999) |
| `--server` | Initialize Beads with a Dolt server instead of the embedded database (requires `dolt`) |
| `--force` | Replace a folder that this script created earlier (marked by `.beadspec-test-data.json`) |

The script refuses to overwrite or delete any folder that it did not create or that has extra files in it.

### Run the desktop app on test data

`bun run dev:test-data [folder] [options]` creates a test project (accepting the same options as `bun run test-data`) and launches the desktop app in development mode against it.

- Uses a separate app identifier (`com.beadsspec.app.testdata`) and isolated home directory so your own settings, window state, and project list stay untouched.
- Shows a **Test data** badge in the window and sets the title to `BeadSpec+ (test data)`.
- Stops the dev server, desktop app, and any spawned Dolt/proxy processes cleanly when the window closes or on Ctrl+C / `SIGTERM`. When no folder is given, the temporary test project is deleted on exit.

### Backend integration tests

`bun run test:integration` builds and runs `src-tauri/tests/integration.rs` and the ignored tests of `src-tauri/tests/mcp/` against real disposable projects in both **embedded** and **server** (Dolt) modes, then removes every temporary folder and stops any server or proxy processes. It also runs `issue_changes.rs`, `needs_you_writes.rs`, `shared_server.rs` and `status_changes.rs`, which create their own projects, and `closing.rs`, which starts the app and closes its main window. That test needs `xvfb-run` and `dbus-run-session` on Linux; on Windows it runs only in CI.

`cargo test` skips tests marked `#[ignore]`. A file in `src-tauri/tests/` with such tests must be on a list in `scripts/test-data/rust-tests.ts`; `bun run test:unit` fails when it is missing.

Requires `bd`, `dolt`, and `openspec` on `PATH` (when any are missing locally, the script prints a notice and skips; in `CI`, missing tools fail the run). Extra arguments are forwarded to the Rust test binary, for example:

```bash
bun run test:integration openspec
```

## Windows screenshots

`bun run visual:windows` photographs BeadSpec+ on Windows, in both themes and at two window sizes. Run it on Windows, or in WSL on a Windows machine. It uses the debugging port of the app's web view: it never moves the mouse, types, or captures the screen, and the window stays hidden.

```bash
# The real app. Get beadspec.exe from the workflow "Windows visual test build".
bun run visual:windows -- --exe path/to/beadspec.exe

# The browser demo in Edge, with full data in every view
bun run visual:windows -- --demo --scale 1,1.25,1.5
```

The images and an `index.md` with problems and console errors go to `build/visual-windows/<time>/`. `--help` lists all options, for example a project to open.

- The test build has its own identifier (`src-tauri/tauri.visual-test.conf.json`), so it never touches the data of an installed BeadSpec+. It adds no tray icon and no global shortcut.
- Everything on the Windows side is in `%LOCALAPPDATA%\BeadSpecVisualTest`. You can delete that folder. From WSL, the first run downloads Node.js for Windows into it.
- To photograph a new view of the app, add one entry to `scripts/visual-windows/views.mjs`. The demo run uses the list in `tests/ui/docs.screenshots.ts`.

## What to test

- Logic in `src/lib/` and `src/utils/`
- Rust functions with non-trivial logic in `src-tauri/src/`
- Critical UI behaviors (filter logic, keyboard navigation) via component tests

Integration tests that run `bd` commands should use a real `bd` environment when possible.

## Rust checks

CI also requires these to pass. Run them before you push a change to Rust code:
- `cargo fmt -- --check`
- `cargo clippy -- -D warnings`
