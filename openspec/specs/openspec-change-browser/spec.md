# OpenSpec Change Browser Specification

## Purpose
Browse OpenSpec changes and connect their outstanding tasks to the project’s Beads ledger.

## Requirements

### Requirement: Changes view as top-level navigation entry
The app SHALL expose a "Changes" view accessible from the top navigation bar alongside the existing list/detail views, **only when the OpenSpec feature flag is enabled**. The view reads `openspec/changes/` in the current project root (resolved from `AppState::current_project()`). When no project is open, the view shows an empty state. When the OpenSpec feature flag is disabled, the Changes view and all related components are not mounted and make no Tauri IPC calls.

#### Scenario: User opens Changes view
- **WHEN** the user clicks "Changes" in the top navigation bar
- **THEN** the Changes view replaces the task list pane content and shows all detected OpenSpec changes

#### Scenario: No project open
- **WHEN** the user navigates to the Changes view with no project connected
- **THEN** an empty state is shown: "Connect a project to see its OpenSpec changes"

#### Scenario: ChangesBrowser not mounted when OpenSpec disabled
- **WHEN** OpenSpec is disabled in Settings
- **THEN** the ChangesBrowser component is not mounted in the layout and makes no Tauri IPC calls

#### Scenario: OpenSpec doc panel not openable when OpenSpec disabled
- **WHEN** OpenSpec is disabled in Settings
- **THEN** the LeafPane does not offer the "OpenSpec Doc" panel type and any existing workspace state referencing it is ignored

### Requirement: Change cards with progress and artifact links
Each OpenSpec change SHALL be rendered as a card showing: change name, progress bar (done/total from `tasks.md`), list of artifact links (proposal, design, specs, tasks — greyed out if absent), and last-modified timestamp. Clicking an artifact link opens it in the system editor.

#### Scenario: Change card displays progress
- **WHEN** a change with `tasks.md` containing 10 tasks (3 done) is shown in the browser
- **THEN** the card shows a progress bar filled to 30% and "3 / 10 tasks"

#### Scenario: Change with no tasks.md
- **WHEN** a change has `proposal.md` and `design.md` but no `tasks.md`
- **THEN** the card shows "No tasks yet" instead of a progress bar

#### Scenario: User opens an artifact from a card
- **WHEN** the user clicks "proposal.md" on a change card
- **THEN** the file opens in the system default editor

### Requirement: Import change to beads action
Each change card SHALL include an "Import to beads" button. The app SHALL import unchecked numbered tasks using native Beads commands. On success the modal SHALL show the number of tasks created and offer navigation to the epic. On failure it SHALL show the error.

#### Scenario: Successful import
- **WHEN** the user clicks "Import to beads" on a change card
- **THEN** the modal shows import progress, then reports the count of tasks created with a "Go to epic" button

#### Scenario: Import already run (epic exists)
- **WHEN** the change already has a corresponding epic in beads (detected by `openspec:<change-name>` label on an existing epic)
- **THEN** the card links to the existing epic and offers to import missing tasks for an incomplete change

#### Scenario: Import fails
- **WHEN** a Beads import command fails
- **THEN** the modal shows the stderr output with a "Retry" button

### Requirement: Archived changes section
The Changes view SHALL include a collapsible "Archived" section at the bottom that lists changes from `openspec/changes/archive/`. Archived changes are read-only: artifact links work, but "Import to beads" is hidden.

#### Scenario: Archived section collapsed by default
- **WHEN** the user opens the Changes view for the first time
- **THEN** the archived section is collapsed, showing only a count ("12 archived changes")

#### Scenario: User expands archived section
- **WHEN** the user clicks the archived section header
- **THEN** archived change cards appear with artifact links but no import button

### Requirement: Filesystem-watched change list
The Changes view SHALL use Tauri's filesystem watcher to detect new changes added or removed in `openspec/changes/` while the view is open. The card list SHALL update without requiring a manual refresh.

#### Scenario: New change added while browser is open
- **WHEN** a new directory appears in `openspec/changes/` (e.g. via `openspec new change` in the terminal)
- **THEN** a new card appears in the Changes view within 2 seconds without any user interaction

### Requirement: Recovery of OpenSpec updates
The OpenSpec view SHALL show the update method and refresh periodically while visible if a local watch fails or the project uses SSH.

#### Scenario: Watch is refused
- **WHEN** a filesystem watch cannot start or reports an error
- **THEN** the view checks for updates periodically and the watcher retries
- **AND** successful recovery refreshes the view and restores the normal status

#### Scenario: Remote project
- **WHEN** an SSH project is open in the OpenSpec view
- **THEN** the view checks for updates at intervals while visible and stops when closed

### Requirement: Inter-change dependency chips on change cards
Each `ChangeCard` SHALL show the changes that block it and those it blocks. Only cards with an imported epic (non-null `ChangeBeadsProgress.epic_id`) SHALL call `get_change_dependencies(project_path, change_slug)` via Tauri. The backend SHALL return only direct Beads dependencies between the change's epic and other epics labelled `openspec:<slug>`, excluding self-links in both directions.

#### Scenario: Change is blocked by another change's epic
- **WHEN** change A's epic has a Beads dependency on change B's epic (i.e. `bd dep add EPIC-A EPIC-B`, meaning A is blocked by B)
- **THEN** change A's card displays a "Blocked by" chip labelled with change B's slug
- **AND** change B's card displays a "Blocking" chip labelled with change A's slug

#### Scenario: Change has no imported epic
- **WHEN** a change has no Beads epic carrying its `openspec:<slug>` label
- **THEN** the card makes no `get_change_dependencies` IPC call
- **AND** no dependency section is rendered on the card

#### Scenario: Change has an epic but no inter-change dependencies
- **WHEN** a change's epic has no Beads dependencies on, or from, other epics carrying any `openspec:*` label
- **THEN** the dependency section is hidden entirely (no "Blocked by" or "Blocking" rows, no empty-state placeholder)

#### Scenario: Dependency points to a non-OpenSpec epic
- **WHEN** a change's epic has a Beads dependency on an epic that does not carry an `openspec:<slug>` label
- **THEN** that dependency is omitted from the response and not shown on the card

#### Scenario: User clicks a dependency chip
- **WHEN** the user clicks any chip in the "Blocked by" or "Blocking" rows
- **THEN** the app navigates to the related change's epic in `TaskDetailPanel`, identical to the existing `imported → EPIC-ID` pill (i.e. sets `view: 'all', taskId: <related-epic-id>`)

#### Scenario: Dependency target slug has no matching change directory
- **WHEN** a dependency chip references a slug whose `openspec/changes/<slug>/` directory no longer exists (e.g., the change was deleted but its epic remains)
- **THEN** the chip still renders using the slug from the Beads label, and clicking it still navigates to the related epic

#### Scenario: Dependencies update after `bd dep add` / `bd dep remove`
- **WHEN** a user adds or removes a Beads dependency between two OpenSpec epics while the Changes view is open
- **THEN** the affected `ChangeCard`(s) re-fetch and re-render their dependency chips within one task-cache refresh cycle (no manual reload required)
