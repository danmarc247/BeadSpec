## MODIFIED Requirements

### Requirement: Rich Markdown Editor with Slash Commands

The system SHALL provide a rich text editor (TipTap) for task descriptions and comments, supporting markdown round-trip (parse on load, serialize on save), live preview, and slash commands. The editor SHALL accept and save descriptions as markdown. Closing a workspace tab or exiting the app with unsaved edits SHALL prompt the user to save, discard, or cancel.

#### Scenario: User opens the description editor
- **WHEN** the user clicks the task description area
- **THEN** the area SHALL switch from rendered markdown to an editable rich-text view
- **AND** the editor SHALL correctly render the markdown content (headings, bold, italic, lists, code fences, task items)
- **AND** the editor SHALL preserve all markdown formatting when the user returns to view mode without editing

#### Scenario: Description created via CLI renders correctly
- **WHEN** a description was created or edited via the `bd` CLI (stored as plain markdown)
- **AND** the user opens the task detail panel
- **THEN** the description SHALL render with correct formatting (no literal asterisks, no collapsed line breaks)
- **AND** line breaks, lists, code blocks, and inline formatting SHALL all display as intended

#### Scenario: User edits and saves a description
- **WHEN** the user edits the description in the rich-text editor and saves
- **THEN** the description SHALL be persisted as markdown (not HTML)
- **AND** running `bd show <id>` SHALL display human-readable markdown for the description field

#### Scenario: Legacy HTML description loads without corruption
- **WHEN** a description in storage begins with a `<` character (legacy HTML saved by the UI)
- **THEN** the editor SHALL load and render it without stripping or corrupting its content
- **AND** if the user saves without editing, the description SHALL remain unchanged in storage

#### Scenario: User types a slash command
- **WHEN** the user types `/` in the editor
- **THEN** a command menu SHALL appear with options including: `/task`, `/code`, `/checklist`, `/heading`, `/quote`
- **AND** pressing Escape SHALL dismiss the menu and keep the `/` character

#### Scenario: User inserts a task reference with /task
- **WHEN** the user selects `/task` from the slash command menu
- **THEN** a fuzzy task picker SHALL appear, seeded with the query typed after `/task `
- **AND** selecting a task SHALL insert a clickable task link: `[BD-123: Task Title](beads://task/123)`
- **AND** in rendered mode, the link SHALL display the current task title (resolved at render time)

#### Scenario: User inserts a code block with /code
- **WHEN** the user selects `/code` from the slash command menu
- **THEN** a code block SHALL be inserted with syntax highlighting
- **AND** a language selector SHALL appear to choose the language

#### Scenario: Unsaved changes to description
- **WHEN** the user has edited the description without saving
- **AND** attempts to navigate away from the task
- **THEN** a confirmation SHALL prompt: "You have unsaved changes. Save or discard?"

#### Scenario: Unsaved changes when closing a workspace tab
- **WHEN** the user closes a workspace tab (via ×, middle-click, Close/Close Others/Close to the Right/Close All, or Cmd/Ctrl+W) while its description has unpersisted edits
- **THEN** a confirmation SHALL prompt: "You have unsaved changes. Save or discard?"
- **AND** if the user picks Save, the edit SHALL persist before the tab closes
- **AND** if the user picks Discard, the edit SHALL be dropped and the tab SHALL close
- **AND** if the user picks Cancel, the tab SHALL remain open

#### Scenario: Unsaved changes when exiting the app
- **WHEN** the user closes the app window while any open tab has unpersisted edits
- **THEN** the same "Save / Discard / Cancel" prompt SHALL appear once, listing affected tabs
- **AND** picking Save SHALL persist all unsaved edits before exit

#### Scenario: Markdown round-trip is byte-identical with the symbol-mention extension loaded
- **WHEN** a description is loaded into the editor and immediately serialized via `editor.storage.markdown.getMarkdown()`
- **THEN** the output SHALL equal the input byte-for-byte
- **AND** the symbol-mention extension SHALL NOT have added any nodes or marks to the document JSON
