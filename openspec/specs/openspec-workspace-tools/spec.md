# openspec-workspace-tools Specification

## Purpose

Let users check the OpenSpec workspace and workflow that their project resolves to.

## Requirements

### Requirement: Inspect the selected workspace
The app SHALL offer on-demand read-only reports for relationship health, context, store registration, worksets, lifecycle actions, schemas, templates, profiles and installed version.

#### Scenario: Check project health
- **WHEN** a user requests health in the current project
- **THEN** the app shows the resolved root and diagnostic status or a retryable failure

#### Scenario: Unrecognized report
- **WHEN** a caller requests an unknown report or adds command arguments
- **THEN** the app rejects the request before starting a process

### Requirement: Keep administrative tools explicit
The app SHALL keep administrative command examples separate from executable reports.

#### Scenario: Inspect a setup command
- **WHEN** a user selects a setup command
- **THEN** the app shows a copyable command and makes no project or machine changes

### Requirement: Hand off agent workflows
The app SHALL offer copyable instructions for OpenSpec agent skills without automatically starting an agent.

#### Scenario: Check an implemented change
- **WHEN** a user asks the agent to verify a planned change
- **THEN** the generated prompt names the change and requests a read-only comparison with its implementation

### Requirement: Manage local OpenSpec setups
The app SHALL offer confirmed local setup, instruction updates with a dry run, project schema creation and forking, local preset linking, personal workset creation and restoration of the global core profile. It SHALL restrict operations to fixed CLI invocations and validated names.

#### Scenario: Confirm a change
- **WHEN** a user selects an operation
- **THEN** the app describes the effects and requires confirmation before the write

#### Scenario: Preview an update
- **WHEN** a user selects an instruction update
- **THEN** the app shows OpenSpec’s dry run before permitting confirmation

#### Scenario: Unsafe or remote operation
- **WHEN** a caller supplies a path instead of a name, requests an unknown operation, or targets SSH or WSL
- **THEN** the app refuses the write

### Requirement: Select integrations and manage local registrations
The app SHALL support explicit OpenSpec 2.4.2 tool IDs, combinations, all or none. It SHALL allow registration of the selected local project as a store, adding registered project folders to a new workset, and forgetting stores and worksets without deleting project files.

#### Scenario: More than one tool
- **WHEN** a user selects two supported integrations
- **THEN** the preview names both tools and installation runs without an interactive prompt after confirmation

#### Scenario: Remove a registration
- **WHEN** a user confirms removal of a selected registration
- **THEN** only the local registration is removed and project folders remain intact

### Requirement: Read change instructions
The change overview SHALL expose the active schema's artifact instructions and apply and archive guidance without executing lifecycle actions.

#### Scenario: Inspect a custom artifact
- **WHEN** a user selects an artifact in an active change
- **THEN** the app requests instructions scoped to that change and artifact and shows the returned guidance

### Requirement: Export a workspace
The app SHALL preview the working context and export a named VS Code workspace in the connected local project after confirmation.

#### Scenario: An existing workspace
- **WHEN** a destination already exists
- **THEN** the app refuses to replace it
