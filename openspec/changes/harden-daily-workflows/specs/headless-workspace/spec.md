## Purpose
Keep local browser access available without giving readers control of the host.

## ADDED Requirements

### Requirement: Service lifecycle
The service SHALL finish stopping its listener before returning and recover a working installation after a failed managed upgrade.

#### Scenario: Stop during event streaming
- **WHEN** a client is streaming events and the operator stops the service
- **THEN** the listener task finishes before stop returns

#### Scenario: Failed update
- **WHEN** a replacement fails its service health check
- **THEN** the installer restores the previous executable and configuration and reports failure

### Requirement: Scoped edits
Browser edits SHALL require separate authorization for the selected project and action.

#### Scenario: Read link or mismatched project
- **WHEN** a reader or an editor for a different project submits a change
- **THEN** the server refuses it without modifying data

#### Scenario: Authorized operator
- **WHEN** an authorized editor submits a current issue edit, comment, checkpoint answer or agent decision allowed by desktop policy
- **THEN** the selected project reflects the change and stale decisions are rejected

### Requirement: Linux container
The published Linux image SHALL run without root and listen on loopback by default.

#### Scenario: Start on Linux
- **WHEN** the operator mounts projects and a private token and starts the documented container
- **THEN** the local authenticated browser can list those projects without a desktop session
