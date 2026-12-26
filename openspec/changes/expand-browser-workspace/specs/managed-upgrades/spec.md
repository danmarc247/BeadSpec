## Purpose
Prevent unrelated files and services from interfering with headless upgrades.

## ADDED Requirements

### Requirement: Verify managed service
The installer SHALL serialize mutations, verify local service health and preserve unrelated files.

#### Scenario: Wrong listener
- **WHEN** a different service returns a redirect or unrelated successful page
- **THEN** the upgrade fails and the earlier state is restored

#### Scenario: Local data
- **WHEN** an upgrade succeeds
- **THEN** files outside known installations remain intact
