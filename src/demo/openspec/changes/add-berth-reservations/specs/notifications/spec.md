## ADDED Requirements

### Requirement: Berth change email

The system SHALL email the skipper when the berth or the time of a reservation changes.

#### Scenario: Berth moved

- **WHEN** a clerk moves a reservation from berth 4 to berth 7
- **THEN** the skipper gets one email that names both berths

## MODIFIED Requirements

### Requirement: Email delivery

The system SHALL send emails within 1 minute and SHALL retry failed deliveries for up to 24 hours.

#### Scenario: Mail server down

- **WHEN** the mail server does not answer
- **THEN** the system retries with growing pauses
- **AND** the message is marked as failed after 24 hours

#### Scenario: Unknown address

- **WHEN** the mail server reports that the address does not exist
- **THEN** the system stops retrying and tells the harbor office

### Requirement: Opt out

A skipper MUST be able to turn off every email except those about their own reservations.

#### Scenario: Newsletter off

- **WHEN** a skipper turns off all optional emails
- **THEN** only emails about their reservations are sent

## REMOVED Requirements

### Requirement: Fax confirmation

**Reason**: No harbor has asked for a fax since 2023, and the provider ends the service in January.

**Migration**: Harbors with a fax number on file get the confirmation by email.
