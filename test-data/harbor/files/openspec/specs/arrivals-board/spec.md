# arrivals-board Specification

## Purpose

Show expected and arrived vessels on the screens in the harbour office and on the pier.

## Requirements

### Requirement: List expected arrivals

The arrivals board SHALL list the arrivals of the next 12 hours, earliest first.

#### Scenario: Arrival is late

- **WHEN** a vessel has not arrived 30 minutes after its expected time
- **THEN** the board marks it as delayed

### Requirement: Refresh by itself

The arrivals board SHALL refresh every 30 seconds without a reload.

#### Scenario: Connection lost

- **WHEN** the board cannot reach the server
- **THEN** it keeps the last list and shows when it was updated
