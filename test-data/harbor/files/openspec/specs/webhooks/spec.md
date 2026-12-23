# webhooks Specification

## Purpose

Receive arrival updates from partner systems and make sure that they are authentic.

## Requirements

### Requirement: Verify signatures

The system SHALL reject a webhook request unless its signature matches the signing key of the partner.

#### Scenario: Wrong signature

- **WHEN** a request arrives with a signature that does not match
- **THEN** the system answers with status 401 and does not process the body
