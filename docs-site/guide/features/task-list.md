# Task List

The task list shows the issues of a Beads project, with groups and filters.

![Task list with KPI bar and grouped issues](/screenshots/task-list.webp)

## Layout

Issues can be grouped by a field or a label. Each group shows a count and can be collapsed.

The bar above the list counts the issues by status. Click a status to filter by it.

## Grouping

Use the **Group** selector in the toolbar to choose the grouping:
- **Status**, **Priority**, **Assignee** or **Type**
- **Label prefix**: the part of a label before the colon, such as `scope` in `scope:api`

## Filtering

- **Search** finds issues by their ID or title.
- **Status** and **Priority** have their own menus. **Filters** has the other fields and the labels. Each value shows its number of issues, and filters can be combined.
- **Clear** removes the filters and the grouping.

**Workspace scope** appears for projects in Git when **Git & PR / Code views** is on. It limits the list to issues with the `worktree:` and `repo:` labels of the open project, and can be switched off. [Quick Capture](/guide/features/quick-capture) adds these labels to new issues. Issues created with `bd create` need them too to appear while the scope is on.

## New issue

Press `N`, or click **+** next to the search. You can set the title, description, type, priority, assignee, labels, a parent issue and an OpenSpec change. Issues with a similar title are shown while you type.

What you wrote is kept as a draft per project when you close the form or when saving fails. After creating, open the new issue or create another one with the same settings.

## Change several issues

Select issues with their checkboxes, with `X`, or with `⌘`/`Ctrl`+click. `Shift`+click selects a range and `⌘A` / `Ctrl+A` the whole list. The toolbar that appears sets the status, priority and assignee; **More** has labels, putting off, and closing with a reason. The same actions are in the menu you get with a right click.

1. A preview shows how many issues change, and which.
2. The issues are changed a few at a time. **Stop** ends it after the ones under way.
3. If something was not changed, each of those issues is listed with the reason. They stay selected, and **Retry** tries only those.

An issue that was changed elsewhere in the meantime is not changed.

## Undo

Every message about a change has an **Undo** button, and `⌘Z` / `Ctrl+Z` takes back the last change. Undo skips issues that were changed again since then, and works until you close BeadSpec.

Comments and closed gates cannot be taken back. BeadSpec says so before you send the comment or close the gate.

## Issue detail

Click an issue to open it as a tab, where its fields can be edited. See [Task Detail](/guide/features/task-detail).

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
