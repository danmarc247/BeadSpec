# Ruflo Memory Panel Specification

## Purpose
Shows notes from Ruflo memory that are related to an issue, when Ruflo is installed and switched on.

## Requirements

### Requirement: Ruflo memory panel in task detail
The task detail pane SHALL show a collapsible "Related memories" section only when Ruflo is enabled and `ruflo` is on PATH. The expanded section SHALL offer Search and Trajectory, defaulting to Search on each task change. Search SHALL query the task title and non-system labels on first expansion, exclude the `session` and `default` namespaces, and expand results in place.

#### Scenario: Sub-tab control appears when expanded
- **WHEN** the user clicks to expand "Related memories" in the task detail pane
- **THEN** a 2-segment control showing "Search" and "Trajectory" is rendered above the result list
- **AND** the "Search" segment is active by default

#### Scenario: Search sub-tab preserves all prior behavior
- **WHEN** the Search sub-tab is active
- **THEN** the panel behaves identically to the pre-change implementation (lazy IPC on first expand, label-augmented query, expand-in-place, `session`/`default` namespace exclusion)

#### Scenario: Sub-tab selection resets when active task changes
- **WHEN** the user navigates to a different task while the Trajectory sub-tab is active
- **THEN** the sub-tab resets to Search on the new task's panel
- **AND** both sub-tabs' caches are cleared

#### Scenario: Each sub-tab fetches lazily on first activation
- **WHEN** the user opens the panel (Search tab fires immediately on first expand)
- **AND** the user then clicks Trajectory for the first time
- **THEN** the Trajectory IPC call fires on that first click, not before
- **AND** returning to Search reuses the already-loaded Search results without re-fetching

#### Scenario: User expands the memory panel for the first time
- **GIVEN** the task has no non-system labels
- **WHEN** the user clicks to expand "Related memories" in the task detail pane
- **THEN** the app runs `ruflo memory search "<title>" --json` and displays the results

#### Scenario: ruflo not on PATH — panel hidden
- **WHEN** the app starts and `ruflo` is not found in the resolved CLI path
- **THEN** the "Related memories" section is not rendered in the task detail pane

#### Scenario: Ruflo memory panel absent when Ruflo disabled
- **WHEN** Ruflo is disabled in Settings
- **THEN** the Ruflo memory panel is not mounted in the task detail panel (no IPC calls made)

#### Scenario: Ruflo memory panel present when Ruflo enabled
- **WHEN** Ruflo is enabled in Settings and ruflo is on PATH
- **THEN** the Ruflo memory panel is mounted in the task detail panel as normal

#### Scenario: No relevant memories found
- **WHEN** `ruflo memory search` returns an empty result
- **THEN** the panel shows "No related memories found"

### Requirement: Memory results shown with expand-in-place
Each memory result SHALL show a title and a truncated excerpt (first 120 characters). Clicking a result expands it in place to show the full memory content. A second click collapses it.

#### Scenario: User expands a memory result
- **WHEN** the user clicks on a truncated memory entry
- **THEN** the full memory content appears inline below the title row; other results remain unchanged

#### Scenario: Multiple results — independent expand state
- **WHEN** two memory results are shown and the user expands the first
- **THEN** only the first result expands; the second remains collapsed

### Requirement: Memory query uses task labels as additional context
When building the ruflo memory search query, the app SHALL append the task's non-system labels (excluding `branch:`, `worktree:`, `repo:`, `openspec:` prefixes) as additional terms to improve recall relevance.

#### Scenario: Labels appended to search query
- **WHEN** a task has title "Fix login timeout" and labels `bug`, `auth`
- **THEN** the ruflo query is "Fix login timeout bug auth" (labels appended, system prefixes excluded)

### Requirement: Deeplink from per-task panel to Memory browser
When both the Ruflo feature flag is enabled and the `ruflo` CLI is available, the per-task `RufloMemoryPanel` SHALL include an "Open in Memory browser" affordance. Activating it SHALL navigate to the top-level Memory view and pre-select the namespace derived from the active task (specifically: any `branch:`, `worktree:`, `repo:`, `openspec:`, and `issue:` facets known for the task).

#### Scenario: User clicks "Open in Memory browser"
- **WHEN** the user clicks "Open in Memory browser" from a task's RufloMemoryPanel
- **THEN** the active view SHALL switch to "memory"
- **AND** the Memory browser SHALL mount with the namespace tree expanded to and the prefix selected at the task's reconstructed namespace (e.g. `branch:<b>|worktree:<w>|repo:<r>|openspec:<change>|issue:<id>`)

#### Scenario: Affordance hidden when gates fail
- **WHEN** either the Ruflo feature flag is disabled or `ruflo` is not on PATH
- **THEN** the "Open in Memory browser" affordance SHALL NOT be rendered in `RufloMemoryPanel`

### Requirement: Trajectory sub-tab surfaces chronological audit entries
On first activation, Trajectory SHALL call `rufloMemorySearch` with `<title> type:trajectory issue:<taskId>`, omitting an empty title. The client SHALL keep only keys containing `|type:trajectory|` across all namespaces, including `session` and `default`. It SHALL read the event chip from `|outcome:<value>` and the timestamp from `|ts:<unix>`, sorting newest first and placing entries without timestamps last.

#### Scenario: User opens Trajectory tab on an issue with multiple trajectory entries
- **WHEN** the user clicks the Trajectory sub-tab on an issue that has three trajectory memory entries with distinct `ts` values
- **THEN** all three entries render in `ts`-descending order
- **AND** each row shows an outcome chip, a relative timestamp with absolute ISO string on hover, and a truncated preview

#### Scenario: User clicks a trajectory row to expand it
- **WHEN** the user clicks a trajectory row
- **THEN** the full memory content expands in place below the row
- **AND** a second click collapses it; other rows remain unchanged

#### Scenario: Issue has no trajectory entries
- **WHEN** `rufloMemorySearch` returns results but none contain `|type:trajectory|` in their key
- **THEN** the empty-state blurb is shown: "No trajectory yet. The `openspec-beads-work` skill writes a trajectory entry when this issue is claimed, blocked, or closed."

#### Scenario: Result key has an unknown outcome value
- **WHEN** a trajectory entry's key contains `|outcome:custom-event|` and `custom-event` is not in the known palette
- **THEN** the outcome chip renders with the neutral fallback style
- **AND** the raw outcome string is accessible (e.g. via `title` attribute on the chip)

#### Scenario: Result key is missing the `ts` segment
- **WHEN** a trajectory entry's key does not contain a `|ts:<unix>|` segment
- **THEN** the row still renders, sorts below all entries that have a `ts`, and displays "—" in the timestamp slot

#### Scenario: Result key does not contain `|type:trajectory|`
- **WHEN** `rufloMemorySearch` returns an entry whose key contains `|type:retrospective|` with the same `issue:` segment
- **THEN** that entry is excluded from the Trajectory tab results

#### Scenario: Strict issue-id filter returns zero entries — fallback applies
- **WHEN** no result key contains both `|type:trajectory|` and `|issue:<taskId>|` for the current task
- **AND** results exist that contain only `|type:trajectory|`
- **THEN** those broader `type:trajectory` results are rendered and no error is shown

#### Scenario: IPC call fails on Trajectory tab
- **WHEN** `rufloMemorySearch` rejects or returns malformed JSON while the Trajectory tab is active
- **THEN** the error message "Could not load memories" is shown, matching the Search tab error behavior

#### Scenario: Trajectory tab is visited a second time for the same task
- **WHEN** the user switches from Trajectory to Search and then back to Trajectory on the same task
- **THEN** no new IPC call is made; the previously loaded trajectory results are reused
- **AND** the sort order and expanded state are preserved from the prior visit

#### Scenario: Multiple trajectory entries — one has `ts`, one does not
- **WHEN** two trajectory entries are loaded, one with a valid `|ts:1700000000|` and one with no `ts` segment
- **THEN** the entry with a valid `ts` renders first (most recent unless equal)
- **AND** the entry without `ts` renders last with "—" in the timestamp slot
