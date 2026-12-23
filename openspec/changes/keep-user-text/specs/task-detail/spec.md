## REMOVED Requirements

### Requirement: Rich Markdown Editor with Slash Commands

**Reason**: A rich text editor rewrites markdown when it saves, which destroyed content.
**Migration**: Descriptions and comments are edited as markdown source. Formatting buttons replace the slash commands.

## ADDED Requirements

### Requirement: Descriptions are edited as markdown source

The system SHALL show a description as rendered, read-only markdown and SHALL edit its markdown source as plain text. The stored description SHALL change only where the user changed it. HTML in a description SHALL be shown as text and SHALL never be executed.

#### Scenario: User edits one word
- **WHEN** the user changes one word of a description that contains `Vec<String>`, `<id>`, a table, an image and an HTML comment
- **THEN** the saved description SHALL differ from the previous one only in that word

#### Scenario: User opens and leaves the editor
- **WHEN** the user presses Edit and leaves without typing
- **THEN** nothing SHALL be written

#### Scenario: User saves
- **WHEN** the user leaves the editor, presses Save, or presses Cmd/Ctrl+Enter
- **THEN** the description SHALL be saved
- **AND** the panel SHALL show that it is saving, and then that it was saved

#### Scenario: User cancels
- **WHEN** the user presses Escape or Cancel after typing
- **THEN** the changes SHALL be dropped without saving
- **AND** the user SHALL be able to undo this
- **AND** undoing it SHALL NOT overwrite text that was saved or typed since then

#### Scenario: User previews
- **WHEN** the user presses Preview
- **THEN** the source SHALL be rendered without being saved

#### Scenario: User links an issue
- **WHEN** the user presses "Link an issue" and picks one
- **THEN** `[<id>: <title>]` SHALL be inserted at the caret
- **AND** the rendered description SHALL show it as a link that opens the issue

### Requirement: Unsaved text is kept

The system SHALL keep unsaved descriptions and unsent comments until they are saved, sent or discarded by the user, including when a tab or the app is closed.

#### Scenario: Saving fails
- **WHEN** saving a description fails
- **THEN** the user's text SHALL stay in the editor with the error and a way to try again

#### Scenario: Description changes somewhere else while editing
- **WHEN** the stored description is no longer the one the user started from
- **THEN** the system SHALL NOT overwrite it
- **AND** the user SHALL see the other version and choose between replacing it and discarding their own

#### Scenario: Editor closes before the save finishes
- **WHEN** the tab is closed and the save then fails
- **THEN** a message SHALL name the issue
- **AND** opening the issue again SHALL show the user's text
