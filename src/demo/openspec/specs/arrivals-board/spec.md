# arrivals-board

## Purpose

Shows on a public screen which vessels arrive today and where they moor.

## Requirements

### Requirement: Today's arrivals

The board SHALL list the arrivals of the day in the order of their arrival time.

#### Scenario: Late vessel

- **WHEN** a vessel is more than 30 minutes late
- **THEN** its new expected time is shown next to the old one

### Requirement: Reconnect

The board SHALL reconnect on its own after the network was down.

#### Scenario: Short outage

- **WHEN** the network returns after two minutes
- **THEN** the board is up to date within 10 seconds
