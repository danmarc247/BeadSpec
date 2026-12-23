# public-api

## Purpose

The JSON API that partners use to read vessels, berths and visits.

## Requirements

### Requirement: API versions

The system SHALL keep each version of the API available for at least one year after a newer one appears.

#### Scenario: Old version

- **WHEN** a client calls a version that was replaced ten months ago
- **THEN** the call works and the response has a `Sunset` header
