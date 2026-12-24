## ADDED Requirements

### Requirement: Durable desktop stores
The desktop app SHALL preserve the previous complete file until the new settings, projects or layout file has been written successfully.

#### Scenario: An interrupted save
- **WHEN** a write fails because the disk is full
- **THEN** the previous file remains intact

#### Scenario: A damaged file
- **WHEN** a store contains truncated JSON
- **THEN** the app keeps its original bytes in a separate file and shows the path to the user before replacing its contents

#### Scenario: Early edit
- **WHEN** a person edits a setting during loading
- **THEN** the app waits until loading finishes to save and keeps all other saved preferences

### Requirement: One writer per desktop profile
The app SHALL allow only one desktop instance per user data directory.

#### Scenario: Launching again
- **WHEN** a second desktop process starts with the same profile
- **THEN** the first shows its main window and the second exits without writing stores

#### Scenario: Independent sessions
- **WHEN** another profile, the browser demo or beadspec-mcp starts
- **THEN** it can run alongside the desktop app
