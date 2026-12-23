## Purpose

Lets clerks reserve a berth for a time range, and makes sure that no berth is promised twice.

## ADDED Requirements

### Requirement: Reserve a berth

The system SHALL let a clerk reserve a berth for a vessel from an arrival time to a departure time.

#### Scenario: Free berth

- **WHEN** a clerk reserves berth 4 for the *Marlin* from 10:00 to 12:00
- **THEN** the reservation appears in the calendar of berth 4
- **AND** the clerk sees its reference number

#### Scenario: Departure before arrival

- **WHEN** the departure time is not after the arrival time
- **THEN** the form explains the mistake and nothing is stored

### Requirement: Reject overlapping reservations

The system SHALL reject a reservation that overlaps another reservation for the same berth. Reservations that only touch, such as 10:00 to 12:00 and 12:00 to 14:00, do not overlap.

#### Scenario: Overlap

- **GIVEN** berth 4 is reserved from 11:00 to 13:00
- **WHEN** a clerk reserves berth 4 from 10:00 to 12:00
- **THEN** the request fails with status `409`
- **AND** the message names the existing reservation

#### Scenario: Two clerks at once

- **WHEN** two clerks reserve the same berth and time at the same moment
- **THEN** exactly one reservation is stored

### Requirement: Check the vessel fits

The system SHALL warn when a vessel is longer or deeper than the berth allows:

- length over all is compared with the berth length
- draught is compared with the depth at low tide

#### Scenario: Vessel too long

- **GIVEN** berth 4 is 12 m long
- **WHEN** a clerk reserves it for a vessel of 14 m
- **THEN** the clerk sees a warning and must confirm

### Requirement: Cancel a reservation

The system SHALL let a clerk cancel a reservation until the vessel has arrived. A cancelled reservation frees the berth at once and stays visible in the history.

#### Scenario: Cancel in time

- **WHEN** a clerk cancels a reservation before arrival
- **THEN** the berth can be reserved again

#### Scenario: Vessel is already moored

- **WHEN** the vessel has been marked as arrived
- **THEN** cancelling is not offered

### Requirement: Search reservations

The system SHALL find reservations by berth, vessel name, call sign and time range, and SHALL return the first page within 300 ms for 100,000 reservations.

#### Scenario: Search by call sign

- **WHEN** a clerk searches for `DK4711`
- **THEN** all reservations of that vessel are listed, newest first
