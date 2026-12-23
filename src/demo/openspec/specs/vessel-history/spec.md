# vessel-history

## Purpose

Lets the harbor office look up earlier visits of a vessel.

## Requirements

### Requirement: Visits of a vessel

The system SHALL list all visits of a vessel, newest first, with berth, arrival and departure.

#### Scenario: Regular guest

- **WHEN** a vessel has more than 50 visits
- **THEN** the page loads them in steps of 50
