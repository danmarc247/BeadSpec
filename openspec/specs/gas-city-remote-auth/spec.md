# gas-city-remote-auth Specification

## Purpose

Manages remote Gas City authentication confirmation and private CA trust roots configured for remote city connections.

## Requirements

### Requirement: Confirm remote authentication
The app SHALL obtain credentials or a request-bound grant only after confirmation and SHALL keep secrets out of the web view.
#### Scenario: An operator selects a protected city
- **WHEN** an operator checks status with a credential helper
- **THEN** the app names the endpoint and helper before running it
#### Scenario: The context changes after a preview
- **WHEN** the saved helper or city differs from the preview
- **THEN** the app refuses to connect

### Requirement: Private trust roots
Saved contexts with absolute local CA files SHALL use only the configured certificates and retain server name verification.

#### Scenario: An invalid CA file
- **WHEN** the certificate bundle cannot be read or contains no certificates
- **THEN** the connection fails without using system roots
