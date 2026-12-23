## MODIFIED Requirements

### Requirement: Supported database

The system SHALL run on Postgres 18. Older versions are refused at startup.

#### Scenario: Old server

- **WHEN** the server reports version 14
- **THEN** the system stops with a message that names the required version

### Requirement: Nightly backups

The system SHALL keep nightly backups for 30 days.

#### Scenario: Restore test

- **WHEN** the weekly restore test runs
- **THEN** it reports how long the restore took

## ADDED Requirements

### Requirement: Temporal keys

The system SHALL use temporal primary keys for tables with a validity period.
