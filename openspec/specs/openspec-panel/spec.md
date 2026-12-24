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
The OpenSpec panel SHALL show the last-known `openspec validate` result for the change with a timestamp. A "Re-validate" button SHALL trigger `run_openspec_validate` and update the result in place. The validate call is on-demand only, not automatic.

#### Scenario: Validate result shown
- **WHEN** the user clicks "Re-validate" in the OpenSpec panel
- **THEN** the app runs `openspec validate <name> --type change --json --no-interactive`, displays "Valid" or a list of errors, and records the timestamp

#### Scenario: Validate result cached across navigation
- **WHEN** the user navigates away from the task and back
- **THEN** the last validate result and timestamp are shown without re-running the command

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
