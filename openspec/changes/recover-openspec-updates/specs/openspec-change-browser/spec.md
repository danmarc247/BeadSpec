## ADDED Requirements

### Requirement: Recovery of OpenSpec updates
The OpenSpec view SHALL show the update method and refresh periodically while visible if a local watch fails or the project uses SSH.

#### Scenario: Watch is refused
- **WHEN** a filesystem watch cannot start or reports an error
- **THEN** the view checks for updates periodically and the watcher retries
- **AND** successful recovery refreshes the view and restores the normal status

#### Scenario: Remote project
- **WHEN** an SSH project is open in the OpenSpec view
- **THEN** the view checks for updates at intervals while visible and stops when closed
