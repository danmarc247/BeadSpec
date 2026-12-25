# OpenSpec Panel Specification

## Purpose
Connect a Beads issue to its corresponding OpenSpec change and surface artifact progress, validation results, and task status.

## Requirements

### Requirement: OpenSpec panel visible when task has openspec label
The task detail pane SHALL render an "OpenSpec" collapsible section when the open task has at least one label matching the pattern `openspec:<change-name>`. When no such label is present, the section SHALL not render (no empty placeholder).

#### Scenario: Task with openspec label — panel rendered
- **WHEN** the user opens a task that has the label `openspec:configurable-list-groupings`
- **THEN** the task detail pane shows an "OpenSpec" section below the existing content with the change name displayed as a header

#### Scenario: Task without openspec label — panel absent
- **WHEN** the user opens a task that has no `openspec:*` label
- **THEN** no OpenSpec section is rendered and no empty placeholder is shown

### Requirement: Artifact links open in system editor
The OpenSpec panel SHALL list the artifact files that exist for the detected change (`proposal.md`, `design.md`, `tasks.md`, and any `specs/**/*.md` files). Each listed file SHALL be a clickable link that opens the file in the OS default editor via Tauri's `open_path` (shell open). Files that do not yet exist for the change SHALL be listed in a muted/disabled style.

#### Scenario: All artifacts present — all links active
- **WHEN** the OpenSpec panel is rendered for a change that has all four artifact types
- **THEN** all four artifact links are clickable and opening one launches the system editor at that file

#### Scenario: Partial artifacts — missing files shown as disabled
- **WHEN** the change has only `proposal.md` (design and specs not yet written)
- **THEN** proposal link is active; design and specs links are visible but muted and non-clickable

#### Scenario: Multiple spec files listed
- **WHEN** the change has specs in `specs/list-grouping/spec.md` and `specs/workspace-context/spec.md`
- **THEN** each spec file is listed individually under a "Specs" sub-heading

### Requirement: Tasks.md progress bar
The OpenSpec panel SHALL display a progress bar showing `done / total` checkboxes parsed from the change's `tasks.md`. The bar SHALL refresh each time the panel is opened (lazy, not live-polled).

#### Scenario: Progress bar reflects checked tasks
- **WHEN** the OpenSpec panel is opened for a change whose `tasks.md` has 10 checkboxes of which 4 are checked
- **THEN** the progress bar shows "4 / 10" and fills to 40%

#### Scenario: No tasks.md — progress bar hidden
- **WHEN** the change does not yet have a `tasks.md`
- **THEN** no progress bar is rendered; instead a "Tasks not created yet" hint is shown

### Requirement: openspec validate status
The OpenSpec panel SHALL show the last `openspec validate` result and timestamp. Validation SHALL run only on demand. "Re-validate" SHALL call `run_openspec_validate` and update the result in place. The panel SHALL record each success or failure in Ruflo memory via `record_openspec_validation`. Recording failures SHALL NOT block or alter the displayed result or show an error there.

#### Scenario: Validate result shown
- **WHEN** the user clicks "Re-validate" in the OpenSpec panel
- **THEN** the app runs `openspec validate --change <name> --json`, displays "Valid" or a
  list of errors, and records the timestamp
- **AND** the app persists the result via `record_openspec_validation(project_path,
  change_slug, result_json)` before clearing the loading state

#### Scenario: Validate result cached across navigation
- **WHEN** the user navigates away from the task and back
- **THEN** the last validate result and timestamp are shown without re-running the command

#### Scenario: Recording the result fails because ruflo is unavailable
- **WHEN** the user clicks "Re-validate" and `record_openspec_validation` rejects (e.g. the
  `ruflo` CLI is not on PATH)
- **THEN** the in-place validate result still renders normally
- **AND** no error toast or banner is shown for the recording failure
- **AND** the failure is logged to the developer console

### Requirement: Differences between issue status and tasks.md ticks
The OpenSpec panel SHALL show when the task of the issue is ticked in `tasks.md` while the issue is not closed. Task and issue SHALL be linked by the `spec_id` or the task number, with the same rules as the sync that ticks tasks. The panel SHALL state both facts, link to `tasks.md`, and offer to close the issue. BeadSpec+ SHALL NOT remove a tick by itself. The overview of the change SHALL list the same differences for all its issues.

#### Scenario: Task ticked but issue open
- **WHEN** the open issue is not closed and its task is ticked in `tasks.md`
- **THEN** the panel shows the task with its line in `tasks.md`, the status of the issue, and a "Close issue" button, without a warning colour

#### Scenario: Difference settled by closing the issue
- **WHEN** the user chooses "Close issue" and Beads closes it
- **THEN** the difference disappears, the user can undo the change, and `tasks.md` is not changed

#### Scenario: No difference
- **WHEN** the status of the issue and its checkbox agree
- **THEN** the panel shows nothing about differences

### Requirement: Warning for a closed issue without a tick
The OpenSpec panel SHALL warn when the issue is closed but the checkbox with its title in `tasks.md` is not ticked. The titles SHALL be compared without regard to case.

#### Scenario: Issue closed but checkbox not ticked
- **WHEN** the open issue is closed and the panel finds its title in `tasks.md` as an unticked checkbox
- **THEN** the panel shows a warning that the checkbox is still unticked

### Requirement: Validation history sub-section
Directly below validation, the OpenSpec panel SHALL show collapsible "Validation history" with up to five latest `record_openspec_validation` entries for this change, newest first. Each row SHALL show a short timestamp, pass/fail badge and one line (`Valid` or the first error). Clicking a row SHALL expand it inline, showing all errors for failures. If `ruflo_version_probe` rejects, the panel SHALL skip history queries and replace the list with a short muted message.

#### Scenario: History populated with recent validations
- **WHEN** the user opens a change's OpenSpec panel and the change has 3 prior recorded
  validations
- **THEN** the "Validation history" sub-section lists those 3 entries, newest-first
- **AND** each row shows a timestamp, a pass-or-fail badge, and a one-line summary

#### Scenario: User expands a failing history row
- **WHEN** the user clicks a history row whose entry has `valid: false`
- **THEN** the row expands inline to show the full list of errors recorded with that entry,
  identical in styling to the inline validate-result error list

#### Scenario: History is empty
- **WHEN** the user opens a change's OpenSpec panel and no prior validations have been
  recorded for the current change in the current branch / worktree / repo
- **THEN** the sub-section renders a single muted line stating no validations have been
  recorded yet
- **AND** no row, badge, or footer is rendered

#### Scenario: More than 5 entries — only 5 shown with footer
- **WHEN** the persisted history for the change has more than 5 entries
- **THEN** by default exactly the 5 most-recent entries are listed
- **AND** a footer shows the total count with a "Show all" affordance that expands the list
  inline (up to a backend cap of 50 entries, no separate route or modal)

#### Scenario: Ruflo CLI is unavailable
- **WHEN** `ruflo_version_probe` rejects (e.g. binary missing or permissions error)
- **THEN** the sub-section renders a single muted line indicating that history requires the
  `ruflo` CLI
- **AND** no `list_openspec_validations` IPC call SHALL be issued
- **AND** no `record_openspec_validation` IPC call SHALL be issued from the validate button

#### Scenario: History is scoped to the current branch / worktree / repo
- **WHEN** the user records a validation on branch `feat/x` in worktree `wA` of repo `R`,
  then switches to worktree `wB` of the same repo and opens the same change
- **THEN** the history list in worktree `wB` SHALL NOT include the entry recorded under
  worktree `wA`
