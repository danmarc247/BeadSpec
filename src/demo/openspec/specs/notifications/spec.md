# notifications

## Purpose

Tells skippers and the harbor office about events that concern them.

## Requirements

### Requirement: Email delivery

The system SHALL send emails within 5 minutes and SHALL retry failed deliveries for up to 6 hours.

#### Scenario: Mail server down

- **WHEN** the mail server does not answer
- **THEN** the system retries every 10 minutes
- **AND** the message is marked as failed after 6 hours

### Requirement: Opt out

A skipper MUST be able to turn off every email.

#### Scenario: Newsletter off

- **WHEN** a skipper turns off all emails
- **THEN** no further email is sent

### Requirement: Fax confirmation

The system SHALL send a fax confirmation to harbors that have a fax number on file.

#### Scenario: Fax number on file

- **WHEN** a reservation is confirmed and the harbor has a fax number
- **THEN** a fax is sent
