# data-layer

## Purpose

Describes what the system expects from its database, and what operators can rely on.

## Requirements

### Requirement: Supported database

The system SHALL run on Postgres 14 or newer.

#### Scenario: Old server

- **WHEN** the server reports version 12
- **THEN** the system logs a warning
