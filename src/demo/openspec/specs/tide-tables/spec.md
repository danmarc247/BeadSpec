# tide-tables

## Purpose

Imports tide times and water levels, which decide when deep vessels can enter.

## Requirements

### Requirement: Daily import

The system SHALL import the tide table of the next 14 days every night.

#### Scenario: Source is down

- **WHEN** the source does not answer
- **THEN** the last table stays in use and the office sees how old it is
