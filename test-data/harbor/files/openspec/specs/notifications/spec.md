# notifications Specification

## Purpose

Tell skippers and staff about changes that affect a visit, in the way they prefer.

## Requirements

### Requirement: Choose notification channels

The system SHALL let each skipper choose email, text message or both.

#### Scenario: Text messages only

- **WHEN** a skipper chose text messages only and an arrival is delayed
- **THEN** the system sends a text message and no email
