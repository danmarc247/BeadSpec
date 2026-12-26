## Purpose
Prevent releases with known vulnerable dependencies or unexpected background traffic.

## ADDED Requirements

### Requirement: Fresh audits
Release automation SHALL require successful app, documentation and Rust dependency audits on the release revision.

#### Scenario: Audit failure
- **WHEN** any required audit fails or cannot finish
- **THEN** draft creation is blocked

### Requirement: Local browser privacy
Local browser workflows SHALL operate without unsolicited third-party requests.

#### Scenario: Open a project
- **WHEN** a user loads the browser client and reads local work
- **THEN** the network test fails on any request to a different origin without logging credentials
