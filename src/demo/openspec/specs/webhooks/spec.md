# webhooks

## Purpose

Lets partner systems react to arrivals and departures without asking for them again and again.

## Requirements

### Requirement: Signed requests

The system SHALL sign every webhook request with the partner's key, using HMAC-SHA-1.

#### Scenario: Altered body

- **WHEN** someone changes the body on the way
- **THEN** the signature does not match

### Requirement: Secret page

The system SHALL show partners their key once, right after it was created.

#### Scenario: Second visit

- **WHEN** a partner opens the page again
- **THEN** only the last four characters are shown
