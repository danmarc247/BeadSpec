# data-layer Specification

## Purpose

Describe how Harbor stores its data and what the rest of the system can rely on.

## Requirements

### Requirement: Store times in UTC

The system SHALL store every point in time in UTC and convert it for display only.

#### Scenario: Daylight saving time ends

- **WHEN** a reservation covers the hour that repeats in October
- **THEN** its length is still correct
