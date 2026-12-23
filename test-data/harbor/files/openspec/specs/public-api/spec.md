# public-api Specification

## Purpose

Give partners read access to berths, arrivals and tides over a JSON interface.

## Requirements

### Requirement: Read arrivals

The public API SHALL return the arrivals of one day as JSON.

#### Scenario: Day without arrivals

- **WHEN** a partner asks for a day without arrivals
- **THEN** the API returns an empty list with status 200
