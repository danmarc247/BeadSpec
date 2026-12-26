# Design

## Context

Reader and editor credentials already exist. The desktop applies typed changes with previously seen values. The Linux service keeps stable settings through updates.

## Goals / Non-Goals

Support everyday issue work in a browser. Keep native installation, credential management, unrestricted commands and bulk edits outside the editor grant.

## Decisions

Use the existing project identity and policy checks for each write. Route single-item creation and triage to the desktop helpers. Hide dead ends in the browser and explain discovery for empty workspaces. Only expose project reads the host can authorize. Test both fixture and real server paths. Reuse an isolated 100000 issue project for measurements.

## Risks / Trade-offs

Avoid stale permissions and out-of-scope writes when switching projects. Verify health before removing old files. Use named fixtures to distinguish an empty response from a working probe. Preserve embedded serialization and complete search.

## Verification on AILAB

The Linux release-profile server used 16 local code generation units and Beads 1.4.2. Three runs of the scale script reused one isolated embedded database with 100,000 generated issues, 3,000 changes and 3,000 main specifications. Each run started a fresh server and made a distinct external edit. Other builds and tests shared the machine, so these numbers describe observed latency under load. They do not establish an isolated speedup.

| Measurement | First run | Second run | Third run |
| --- | ---: | ---: | ---: |
| Initial issue list | 16.857 s | 30.615 s | 25.481 s |
| Repeat issue list | 505 ms | 633 ms | 705 ms |
| Initial specification list | 297 ms | 339 ms | 377 ms |
| Repeat specification list | 223 ms | 309 ms | 291 ms |
| First issue detail after edit | 8.637 s | 15.505 s | 13.075 s |
| Edit visible including bd update | 15.396 s | 28.207 s | 26.619 s |
| Peak server RSS in KiB | 382,500 | 381,524 | 381,600 |

The full issue response still transfers about 38.6 MB. BEADSPEC-kw61v tracks faster first results and edit refresh. The browser test separately verifies that late issue and change matches remain reachable.

The Linux browser smoke test creates an issue in an isolated project, changes priority, verifies persistence through bd after shutdown, rejects reader writes and opens a synthetic Gas City configuration. The live WSL check verified reader continuity and project-specific editor decisions without writing to user projects.

The Linux candidate container and browser smoke tests passed in [CI run 52013758609](https://github.com/danmarc247/BeadSpecPlus/actions/runs/52013758609).
