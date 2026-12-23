## ADDED Requirements

### Requirement: Key expiry

A webhook key SHALL expire one year after it was created. The system SHALL remind the partner 30 days before.

#### Scenario: Reminder

- **WHEN** a key expires in 30 days
- **THEN** the partner's technical contact gets an email with a link to create a new key

## MODIFIED Requirements

### Requirement: Signed requests

The system SHALL sign every webhook request with **all active keys** of the partner, using HMAC-SHA-256.

#### Scenario: Two active keys

- **GIVEN** a partner has two active keys
- **WHEN** the system sends a request
- **THEN** the `Harbor-Signature` header holds one signature per key

#### Scenario: Altered body

- **WHEN** someone changes the body on the way
- **THEN** no signature matches

## RENAMED Requirements

- FROM: `### Requirement: Secret page`
- TO: `### Requirement: Key page`
