# Task Detail

Open an issue to see **Details**, **Dependencies** and **Activity**. On desktop, enabling Git and GitNexus adds **Code changes** and **Impact**.

The editing and undo instructions below describe the desktop app. In the [0.7 Web View preview](./web-companion.md#what-it-shows), an editor link lets you change the title, description, status, priority, assignee and labels in selected projects. Use the desktop for other fields and undo.

![Task detail panel showing fields and description editor](../../public/screenshots/task-detail.webp)

## Details tab

Fields are edited in place and sent to `bd` right away. Texts are saved when you leave them. Every change can be undone with the message that appears, or with `Ctrl+Z` / `⌘Z`.

Only fields with a value are shown. The others are in the menu **Add a field**.

| Field | How to edit |
|---|---|
| Title | Click the title text to edit inline |
| Status | Click the status badge → pick from dropdown |
| Priority | Click the priority indicator → pick P0–P4 |
| Assignee | Click the assignee field → type a username |
| Labels | Click **+** next to labels to add; click a label chip to remove |
| Due date | Click the date → pick a day or remove it. The date turns amber once the day has passed |
| Put off until | Click the date → pick a day, or **Bring back now** |
| Estimate | Click it and type, for example, `90m`, `1.5h` or `1h 30m` |
| Reference | Click it and type the ID or web address of the work in another system. A web address can be opened in the browser |
| Part of | Pencil to choose another parent, **✕** to remove it |
| Links | **✕** to remove a link. **Add a field** has **Waits for**, **Needed by** and **Found during**. The menu of the issue has **Related to**, **Duplicate of** and **Replaced by** |
| Description, acceptance criteria, design, notes | Click **Edit** (see below) |

### Texts

The description, the acceptance criteria, the design and the notes are shown as rendered Markdown, including tables, checklists and code blocks. Click **Edit** to change the Markdown source.

- **Your text is not rewritten.** Only your own edits change it. Text such as `Vec<String>` or `<id>` stays as it is.
- **Save** by leaving the editor, with `⌘Enter` / `Ctrl+Enter`, or with **Save**. `Esc` cancels, and the message that appears can undo that.
- **Preview** shows the result without saving.
- The buttons insert a heading, checklist, quote or code block, and **Link an issue** inserts a link to another issue.
- **If saving fails**, your text stays in the editor. Unsaved text is also kept when you close the tab or the app.

HTML is shown as text. Images from the web are not loaded; click their name to open them in your browser.

### When somebody else changed the same field

An agent or a colleague can change a field while you are editing it. BeadSpec+ compares the field with what you saw before it writes, and overwrites nothing. It shows your value and the one that is in the issue now:

- **Use mine** saves your value.
- **Use the other version** or **Keep the other** drops yours. The message that appears can undo that.
- **Merge by hand**, for texts, keeps the other version above the editor, with the words marked that yours does not have. Take over what you need, then click **Save**.

Changes of other fields do not matter.

### Human decision flag

**Ask a person to decide** in the menu of an issue adds the `human` label. The issue then shows **Needs decision** and appears in [Needs you](./needs-you.md). Click **Needs decision** to remove the label.

## Dependencies tab

Shows what has to be done before this issue and what waits for it, as a [graph or a list](./dependency-graph.md). From here you can:
- See which issues block this one and which issues this one blocks
- Click any card to open that issue
- Press `Backspace` to go back

## Activity tab

All changes to the issue, in order of time:
- Status changes
- Field edits
- Comments added
- Label changes

**Dolt revisions** lists each Dolt commit that changed the issue, with the values of the fields before and after.

![Activity tab showing status-change events and Dolt revision rows](../../public/screenshots/task-activity.webp)

### Adding a comment

Type in the comment box at the bottom of the **Details** tab and press `⌘Enter` / `Ctrl+Enter`, or click **Send**. The comment is stored exactly as typed. A comment you have not sent is kept when you close the tab.

## Code changes tab

Shows the commits and pull requests that belong to the issue, with their changed lines. See [Code Changes](./code-changes.md).

## Impact tab

Shows upstream callers, downstream calls, affected flows, and a risk level for functions changed in the issue or entered by name. Requires a local or WSL GitNexus index. See [GitNexus](./gitnexus.md#impact).
