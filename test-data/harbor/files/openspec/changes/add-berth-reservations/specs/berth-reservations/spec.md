## ADDED Requirements

### Requirement: Reject overlapping reservations

The system SHALL reject a reservation that overlaps another reservation for the same berth.

#### Scenario: Overlap

- **WHEN** a clerk reserves berth 4 from 10:00 to 12:00 and it is already reserved from 11:00
- **THEN** the request fails and names the existing reservation

#### Scenario: Touching ranges

- **WHEN** berth 4 is reserved until 12:00 and a clerk reserves it from 12:00
- **THEN** the reservation is accepted

### Requirement: Search reservations

The system SHALL list the reservations of a berth for a given date range.

#### Scenario: Reservations in range

- **WHEN** a clerk searches berth 4 for one week
- **THEN** the system returns every reservation that starts or ends in that week, earliest first
