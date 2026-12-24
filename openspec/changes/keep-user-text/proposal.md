## Why

BeadSpec+ lost text that people had written. The rich text editor rewrote markdown on save, so one typed character removed generics, placeholders, tables, images and comments from a description. The comment box dropped list and emphasis markers. Answers to decisions left the screen before `bd` had accepted them, and a failure was only logged.

## What Changes

- Descriptions are shown as rendered markdown and edited as plain markdown source, with a preview and formatting buttons. TipTap and the slash menu are removed.
- Unsaved descriptions, comments and answers are kept in local storage until they are saved, sent or discarded.
- A description that was changed somewhere else is never overwritten without asking.
- A decision stays in the list until `bd` succeeds. Closing without an answer is named as such and confirmed.
- OpenSpec documents and reviews use the same renderer, so tables and checklists display correctly.
- `bd human respond` receives the answer in `--response=`, and child issue ids are accepted.

## Non-goals

- Merging two versions of a description.
- Loading remote images. The content policy blocks them; they are named and can be opened in the browser.

## Impact

- React: `MarkdownView`, `DescriptionEditor`, `CommentsSection`, `OpenSpecDocPanel`, `ReviewMarkdownViewer`, `BdHumanQueue`, `useHumanQueue`, `ProjectSwitcher`
- Tauri commands: `bd_human_respond`, `bd_human_dismiss`
- Replaces the editor described in `description-markdown-editor`. The delta in `inline-impact-on-mentions` modifies a requirement that this change removes, so archive that change first.
