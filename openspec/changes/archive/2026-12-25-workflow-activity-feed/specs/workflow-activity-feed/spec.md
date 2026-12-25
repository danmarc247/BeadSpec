## ADDED Requirements

### Requirement: Activity feed view

The system SHALL provide a top-level "Activity" view rendering a chronological list of `ActivityEvent` rows sourced from the `workflow:activity` Tauri event topic, seeded on mount by the `list_recent_events` command. The view SHALL be reachable from the top navigation bar whenever a project is connected.

#### Scenario: New event appears after bd close

- **WHEN** a bd issue is closed in the terminal
- **THEN** a `bd.close` row SHALL appear in the Activity feed within 2 seconds, showing the issue's kind badge and summary

#### Scenario: Empty state

- **WHEN** no events have been emitted since app launch and no ruflo memory rows with `type:event` exist
- **THEN** the feed SHALL display an "No activity yet" empty-state message and no rows

#### Scenario: Backend unavailable

- **WHEN** `list_recent_events` throws an error on mount
- **THEN** an error toast SHALL appear with a "Retry" action
- **AND** the feed SHALL not crash or show a blank white screen

#### Scenario: Events older than 7 days are absent

- **WHEN** the ring buffer contains an event whose `ts` is more than 7 days in the past
- **THEN** that event SHALL NOT be returned by `list_recent_events` and SHALL NOT appear in the feed

---

### Requirement: Kind multi-select filter

The feed SHALL use the shared filter bar (`docs/developers/view-filters.md`) with a text search and multi-select filters by event source and by kind of event. Its state SHALL be remembered per project in `layout.json`.

#### Scenario: User selects a subset of sources

- **WHEN** the user selects only "Hooks" in the Source filter
- **THEN** only rows with `source == "hook"` SHALL be visible; all other rows are hidden

#### Scenario: Deselect all shows everything

- **WHEN** no filter is active
- **THEN** all loaded rows SHALL be visible

#### Scenario: Filters are remembered

- **WHEN** the user selects a filter and restarts the app
- **THEN** the filter SHALL be active again for that project, and for no other project

---

### Requirement: Time range filter

The feed SHALL offer "Last hour", "Today" and a range of days. By default it SHALL show every loaded event, up to the newest 1,000 of the seven days that the app keeps, and SHALL say so when that limit is reached.

#### Scenario: "Last hour" narrows correctly

- **WHEN** the user selects "Last hour"
- **THEN** only events with `ts` within the last 60 minutes SHALL be visible

#### Scenario: A range of days includes both ends

- **WHEN** the user enters a first and a last day
- **THEN** events from the start of the first day to the end of the last day, in local time, SHALL be visible

#### Scenario: No range on first load

- **WHEN** the feed is opened for a project without remembered filters
- **THEN** no range SHALL be active

---

### Requirement: Auto-follow / jump-to-latest

The feed SHALL auto-pin to the latest (bottom) row by default. Auto-follow SHALL disengage when the user scrolls more than 50px above the bottom, and a "Jump to latest" pill SHALL appear. Clicking the pill SHALL re-engage auto-follow and scroll to the bottom.

#### Scenario: New event auto-scrolls while pinned

- **WHEN** auto-follow is engaged and a new event arrives on `workflow:activity`
- **THEN** the feed SHALL scroll to bring the new row into view without user action

#### Scenario: User scroll disables auto-follow

- **WHEN** the user scrolls upward more than 50px from the bottom of the feed
- **THEN** auto-follow SHALL disengage
- **AND** a "Jump to latest" pill SHALL appear in the bottom-right corner

#### Scenario: Jump-to-latest pill re-engages auto-follow

- **WHEN** the "Jump to latest" pill is visible and the user clicks it
- **THEN** the feed SHALL scroll to the bottom
- **AND** auto-follow SHALL re-engage
- **AND** the pill SHALL disappear

---

### Requirement: Row expansion

Each row SHALL be expandable to show the full `detail` JSON payload, pretty-printed and selectable. Expanding one row SHALL NOT collapse others (multiple rows may be expanded simultaneously).

#### Scenario: Row expands on click

- **WHEN** the user clicks a row's summary area
- **THEN** the row expands to reveal the `detail` JSON payload in a `<pre>` block

#### Scenario: Expanded row collapses on second click

- **WHEN** an expanded row's summary area is clicked again
- **THEN** the expanded `detail` section collapses

#### Scenario: Detail JSON is selectable

- **WHEN** a row is expanded
- **THEN** the text in the `<pre>` block SHALL be selectable for copy

---

### Requirement: 7-day persistence horizon

The ring buffer SHALL retain events for at most 7 days, enforced by evicting stale entries during each `push()` call. Underlying ruflo memory rows are NOT deleted — eviction affects only the in-process ring buffer.

#### Scenario: Eviction occurs during push

- **WHEN** a new event is pushed to the ring buffer and older events exceed the 7-day threshold
- **THEN** those older events SHALL be removed from the buffer before the new event is inserted

#### Scenario: Evicted events remain in ruflo memory

- **WHEN** an event is evicted from the ring buffer
- **THEN** the underlying ruflo memory row SHALL still be retrievable via `ruflo memory search`
