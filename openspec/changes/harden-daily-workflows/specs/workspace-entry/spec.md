## Purpose
Help people reach useful work quickly on first use and in large repositories.

## ADDED Requirements

### Requirement: Direct entry
Users SHALL be able to reach their work after choosing a project without completing advanced configuration.

#### Scenario: First project
- **WHEN** a user opens a project during setup
- **THEN** they can go directly to work and return to configuration later

### Requirement: Large project navigation
The UI SHALL keep rendered lists bounded and make late results accessible.

#### Scenario: Large fixture
- **WHEN** a user searches among 100000 issues and 3000 changes
- **THEN** late matches open correctly with fewer than 100 issue rows and 40 change cards mounted
