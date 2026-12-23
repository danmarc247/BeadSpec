# Task Detail

Click any issue in the task list to open its detail panel as a tab. It has the tabs **Details**, **Dependencies**, **Activity**, **Code changes** and **Impact**.

![Task detail panel showing fields and description editor](/screenshots/task-detail.png)

## Details tab

Fields are edited in place and sent to `bd` right away. The description is saved when you leave it.

| Field | How to edit |
|---|---|
| Title | Click the title text to edit inline |
| Status | Click the status badge → pick from dropdown |
| Priority | Click the priority indicator → pick P0–P4 |
| Assignee | Click the assignee field → type a username |
| Labels | Click **+** next to labels to add; click a label chip to remove |
| Description | Click **Edit** (see below) |

### Description

Descriptions are shown as rendered Markdown, including tables, checklists and code blocks. Click **Edit** to change the Markdown source.

- **Your text is not rewritten.** Only what you type changes. Text such as `Vec<String>` or `<id>` stays as it is.
- **Save** by leaving the editor, with `⌘Enter` / `Ctrl+Enter`, or with **Save**. `Esc` cancels, and the message that appears can undo that.
- **Preview** shows the result without saving.
- The buttons insert a heading, checklist, quote or code block, and **Link an issue** inserts a link to another issue.
- **If saving fails**, your text stays in the editor. Unsaved text is also kept when you close the tab or the app.
- **If the description changed somewhere else** while you were editing, nothing is overwritten. You see the other version and decide which one to keep.

HTML is shown as text. Images from the web are not loaded; click their name to open them in your browser.

### Human decision flag

The **flag for human decision** button (⚑) toggles the `human` label on an issue. Flagged issues appear in the [Human Queue](/guide/features/human-queue) chip in the toolbar.

## Dependencies tab

Shows what has to be done before this issue and what waits for it, as a [graph or a list](/guide/features/dependency-graph). From here you can:
- See which issues block this one and which issues this one blocks
- Click any card to open that issue
- Press `Backspace` to go back

## Activity tab

A chronological log of all changes to the issue:
- Status changes
- Field edits
- Comments added
- Label changes

**Dolt revisions** — each Dolt commit that touched this issue's row is shown, letting you see the exact before/after of every field change, even ones not captured in comments.

![Activity tab showing status-change events and Dolt revision rows](/screenshots/task-activity.png)

### Adding a comment

Type in the comment box at the bottom of the **Details** tab and press `⌘Enter` / `Ctrl+Enter`, or click **Send**. The comment is stored exactly as typed. A comment you have not sent is kept when you close the tab.

## Code changes tab

Shows the commits and pull requests that belong to the issue, with their changed lines. See [Code Changes](/guide/features/code-changes).
