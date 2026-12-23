# Task List

The task list is BeadSpec's primary view — a virtualized, filterable list of all issues in your Beads project.

![Task list with KPI bar and grouped issues](/screenshots/task-list.png)

## Layout

The task list shows issues grouped by a configurable field (status, assignee, priority, or label). Each group shows a count and can be collapsed. Scroll performance is maintained via virtualization even with thousands of issues.

A **KPI bar** above the list shows live status counts (open, in progress, blocked, closed). Clicking a status chip applies a filter for that status.

## Grouping

Use the **Group by** selector in the toolbar to change grouping. Common groupings:
- **Status** (default) — open, in progress, blocked, closed
- **Assignee** — see each person's workload
- **Priority** — P0 through P4
- **Label** — any label prefix (e.g. `type:*`, `scope:*`)

## Filtering

The filter bar accepts:
- Free text (searches title and description)
- `status:open`, `status:in_progress`, `status:blocked`, `status:closed`
- `assignee:username`
- `priority:0` through `priority:4`
- `label:bug`, `label:enhancement`, or any label value
- Combinations: `status:open priority:0`

When the Ruflo integration is enabled, the filter bar also shows **workspace context chips** for the active `branch:`, `worktree:`, and `repo:`. Clicking a chip narrows the list to issues carrying that label. [Quick Capture](/guide/features/quick-capture) applies these labels automatically; issues created via `bd create` in a terminal can carry the same labels to stay visible in the right chip.

![Filter bar with workspace context chips active](/screenshots/filter-bar-chips.png)

## New issue

Press `N`, or click **+** next to the search. You can set the title, description, type, priority, assignee, labels, a parent issue and an OpenSpec change. Issues with a similar title are shown while you type.

What you wrote is kept as a draft per project when you close the form or when saving fails. After creating, open the new issue or create another one with the same settings.

## Change several issues

Select issues with their checkboxes, with `X`, or with `⌘`/`Ctrl`+click. `Shift`+click selects a range and `⌘A` / `Ctrl+A` the whole list. The toolbar that appears sets the status, priority and assignee; **More** has labels, putting off, and closing with a reason. The same actions are in the menu you get with a right click.

1. A preview shows how many issues change, and which.
2. The issues are changed a few at a time. **Stop** ends it after the ones under way.
3. If something was not changed, each of those issues is listed with the reason. They stay selected, and **Retry** tries only those.

An issue that somebody else changed in the meantime is left alone.

## Undo

Every message about a change has an **Undo** button, and `⌘Z` / `Ctrl+Z` takes back the last change. Undo only touches issues that nobody changed since, and works until you close BeadSpec.

Comments and closed gates cannot be taken back. BeadSpec says so before you send the comment or close the gate.

## Issue detail

Click any issue to open its detail panel as a tab. From the detail panel you can edit all fields inline. See [Task Detail](/guide/features/task-detail) for the full breakdown.

## Keyboard navigation

| Shortcut | Action |
|---|---|
| `↑` / `↓` | Move between issues (opens preview tab) |
| `J` / `K` | Move the highlight down / up |
| `Enter` | Pin selected issue as a tab |
| `N` | New issue (when no input is focused) |
| `Space` | Quick status change |
| `.` | Open the menu of the highlighted issue |
| `X` | Select or deselect |
| `Escape` | Clear the selection |
| `/` | Focus filter input |

See [Keyboard Shortcuts](/guide/keyboard-shortcuts) for the full list.
