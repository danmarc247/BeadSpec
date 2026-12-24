## ADDED Requirements
### Requirement: Review OpenSpec customization
The application SHALL preview local customization before applying a profile, preset, template, integration or installation change in a connected project.

#### Scenario: Settings change before approval
- **WHEN** a user tries to apply a stale preview
- **THEN** the app requires another review

#### Scenario: Profile selection
- **WHEN** a user chooses specific workflows
- **THEN** the review identifies the global change and shows the selected workflows

### Requirement: Author local change documents
The app SHALL load Markdown from active changes for editing and require a new review after any concurrent edit.

#### Scenario: An existing plan changes
- **WHEN** another tool updates the loaded file
- **THEN** the save fails without overwriting the new content
