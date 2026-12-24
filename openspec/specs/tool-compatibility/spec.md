# tool-compatibility Specification

## Purpose

Define how the desktop opens Beads HTTP attachments and uses local OpenSpec and Beads tooling for validation and task import.

## Requirements

### Requirement: Beads HTTP attachments
BeadSpec+ SHALL use native Beads commands for workspaces attached with bd connect.

#### Scenario: An attached Gas City rig is opened
- **WHEN** Beads reports the HTTP backend for the selected workspace
- **THEN** BeadSpec+ reads and writes through the native client without starting a local Beads server.

### Requirement: OpenSpec validation
BeadSpec+ SHALL use the installed OpenSpec CLI to validate changes.

#### Scenario: A user validates an active change
- **WHEN** the user requests validation in BeadSpec+
- **THEN** the application reports the validity and errors returned by OpenSpec.

### Requirement: OpenSpec task import
BeadSpec+ SHALL use native Beads commands to import unchecked numbered OpenSpec tasks as children of a change-labeled epic.

#### Scenario: An interrupted import is retried
- **WHEN** a user retries an import with tasks already linked to the change
- **THEN** BeadSpec+ reuses the existing epic and imports only missing tasks.
