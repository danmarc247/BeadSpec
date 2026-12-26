## Purpose
Make everyday issue management possible from a browser connected to WSL.

## ADDED Requirements

### Requirement: Issue lifecycle
A project editor SHALL be able to create and triage individual issues subject to the desktop policy.

#### Scenario: Authorized work
- **WHEN** an editor creates an issue and changes status, priority, assignee or labels
- **THEN** the project reflects each accepted edit and reports stale conflicts

#### Scenario: Wrong grant
- **WHEN** a reader or an editor for a different project attempts a write
- **THEN** no issue changes

### Requirement: Browser navigation
The browser SHALL offer working views and explain how to open a project.

#### Scenario: First visit
- **WHEN** no project is selected
- **THEN** the browser explains selection and host discovery without requesting native setup

#### Scenario: Unsupported tools
- **WHEN** a tool cannot run in this browser session
- **THEN** primary navigation omits its unavailable view

### Requirement: Project metadata
Git, Gas City and saved cost summaries SHALL be restricted to project roots supplied by the host. No command execution, prompts or credentials are exposed by these reads.

#### Scenario: An observer adds a folder
- **WHEN** a browser adds another folder to its observer list
- **THEN** the folder does not gain access to scoped metadata

#### Scenario: Opening the server without a private link
- **WHEN** a visitor opens Web View without credentials
- **THEN** the page explains where to get access on WSL, Linux and desktop, and keeps pasted private URLs out of authentication requests
