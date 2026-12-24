# ssh-workspaces Specification

## Purpose

Access Beads-backed projects and their OpenSpec changes from BeadSpec+ over SSH.

## Requirements

### Requirement: SSH project connection
BeadSpec+ SHALL connect to a remote checkout using the installed OpenSSH client, existing authentication, and a trusted host key. It SHALL run Beads commands in the selected remote checkout.

#### Scenario: An SSH project is opened
- **WHEN** a user opens an SSH destination with an absolute checkout path
- **THEN** the app displays the remote issues and sends mutations to the remote CLI.

#### Scenario: OpenSSH rejects a host
- **WHEN** OpenSSH rejects the host key or authentication
- **THEN** the app reports the failure and leaves the previous project available.

### Requirement: Gas City rig discovery
BeadSpec+ SHALL list rigs in a user-selected remote Gas City directory and allow opening a Beads-backed rig. It SHALL read the city's files and SHALL NOT run `gc` for this.

#### Scenario: A rig is selected
- **WHEN** a user chooses a rig from a remote city's rig list
- **THEN** the app opens the rig checkout on the same SSH host.

#### Scenario: The folder is not a city
- **WHEN** the selected remote folder has no `city.toml`
- **THEN** the app says so and does not run `gc` in it.

### Requirement: Remote OpenSpec access
BeadSpec+ SHALL browse remote change artifacts and run validation on the SSH host. Import SHALL use the remote tasks file and remote Beads ledger.

#### Scenario: An OpenSpec change is viewed remotely
- **WHEN** a user browses or validates a change in an SSH project
- **THEN** the app reads the remote artifacts and reports the remote CLI validation result.
