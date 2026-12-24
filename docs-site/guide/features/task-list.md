# Task List

The task list shows the issues of a Beads project, with groups and filters.

![Task list with KPI bar and grouped issues](../../public/screenshots/task-list.webp)

## Layout

Issues can be grouped by a field or a label. Each group shows a count and can be collapsed.

The bar above the list counts the issues by status. Click a status to filter by it.

An open issue with a due date shows it next to its ID. Once the date has passed, the row says by how many days, in amber. Work that is due on a day is overdue from the next day.

## Grouping

Use the **Group** selector in the toolbar to choose the grouping:
- **Status**, **Priority**, **Assignee** or **Type**
- **Label prefix**: the part of a label before the colon, such as `scope` in `scope:api`

## Filtering

- **Search** finds issues by their ID or title.
- **Status** and **Priority** have their own menus. **Filters** has the labels. Each value shows its number of issues, and filters can be combined.
- **Due** appears when an open issue has a due date. It has the groups **Overdue**, **Next 7 days**, **Later** and **No due date**. Closed issues are in none of them.
- **Clear** removes the filters and the grouping.

**Workspace scope** appears for projects in Git when **Git & PR / Code views** is on. It limits the list to issues with the `worktree:` and `repo:` labels of the open project, and can be switched off. [Quick Capture](./quick-capture.md) adds these labels to new issues. Issues created with `bd create` need them too to appear while the scope is on.

## Workflow runs

A workflow that was started from a [formula](./health-and-formulas.md#formulas) or by Gas City can add dozens of issues. The list shows each run as one row, with the finished steps, and the number of its issues that the current view and filters include. Click the row, or press `Enter` on it, to show them. The arrow at the end opens the issue that the run started with.

- **Fold … workflow runs** above the list switches this off. Every step then has its own place in the list.
- All counts include the steps, whether they are folded or not. The same steps are counted in **Progress** and listed in **Needs you**.
- A search opens the runs that contain a match.
- The checkbox of a run selects all of its issues in the list.

## Changes since you last looked

An issue that others changed has a dot, with what changed: the status it had before, new comments, or changed text. A new issue says **New**. Changes of the priority, the labels or the assignee are not marked.

- An issue counts as seen after it was open for a moment. What was new stays above its fields until you leave it.
- The line below the filters counts the changed issues. **Show** lists only those, closed ones included. A folded workflow run says how many of its issues changed.
- **Mark all as seen** removes all marks in the project, also those of plans. The message has an **Undo** button.

Your own changes in BeadSpec+ are not marked. Changes by agents, by `bd` in a terminal and by other people are.

BeadSpec+ keeps this on your computer, for up to 20,000 issues per project. Worktrees of the same repository share it, and nothing is written to the project. When a project is opened for the first time, everything counts as seen.

## New issue

Press `N`, or click **+** next to the search. You can set the title, description, type, priority, assignee, labels, a parent issue and an OpenSpec change. Issues with a similar title are shown while you type.

What you wrote is kept as a draft per project when you close the form or when saving fails. After creating, open the new issue or create another one with the same settings.

## Change several issues

Select issues with their checkboxes, with `X`, or with `⌘`/`Ctrl`+click. `Shift`+click selects a range and `⌘A` / `Ctrl+A` the whole list. The toolbar that appears sets the status, priority and assignee; **More** has labels, putting off, and closing with a reason. The same actions are in the menu you get with a right click.

1. A preview shows how many issues change, and which.
2. The issues are changed a few at a time. **Stop** ends it after the ones under way.
3. If something was not changed, each of those issues is listed with the reason. They stay selected, and **Retry** tries only those.

An issue that was changed elsewhere in the meantime is not changed.

## Notes, links and deleting

The menu of an issue (right click, or `.`) also has these actions:

| Action | Effect |
|---|---|
| **Add a note…** | Adds text to the notes of the issue, which are shown below its description |
| **Connect to another issue → Related to…** | Links two issues. Neither blocks the other |
| **Connect to another issue → Duplicate of…** | Closes the issue and links it to the one to keep |
| **Connect to another issue → Replaced by…** | Closes the issue and links it to its replacement |
| **Delete** | Deletes the issue with its comments and its links. In the texts of linked issues, its ID becomes `[deleted:ID]` |

BeadSpec+ asks first when you delete several issues, when a gate would release other work, and when an undo is not possible or has not been tested. The last case includes projects in WSL and over SSH.

## Undo

Every message about a change has an **Undo** button, and `⌘Z` / `Ctrl+Z` takes back the last change. Undo skips issues that were changed again since then, and works until you close BeadSpec+.

The actions under [Notes, links and deleting](#notes-links-and-deleting) can also be undone after a restart. The issues are saved in the data folder of BeadSpec+ first: for up to 30 days, with at most 50 actions per project and 200 MB in total. An undo restores the ID, texts, times, comments and links. After a deletion, the entries of the audit log in Beads do not come back.

Comments and closed gates cannot be taken back. BeadSpec+ says so before you send the comment or close the gate.

## Issue detail

Click an issue to open it as a tab, where its fields can be edited. See [Task Detail](./task-detail.md).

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

See [Keyboard Shortcuts](../keyboard-shortcuts.md) for the full list.
