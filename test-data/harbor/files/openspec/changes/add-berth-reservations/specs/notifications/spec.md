## ADDED Requirements

### Requirement: Email on berth reassignment

The system SHALL email the skipper when a reservation moves to another berth.

#### Scenario: Berth reassigned

- **WHEN** a clerk moves a reservation from berth 4 to berth 7
- **THEN** the skipper receives an email that names both berths

## MODIFIED Requirements

### Requirement: Choose notification channels

The system SHALL let each skipper choose email, text message or both. Changes to a berth SHALL always be sent by email.

#### Scenario: Text messages only

- **WHEN** a skipper chose text messages only and an arrival is delayed
- **THEN** the system sends a text message and no email

#### Scenario: Berth change with text messages only

- **WHEN** a skipper chose text messages only and the berth changes
- **THEN** the system sends an email as well
